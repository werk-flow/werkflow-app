// Preloaded in the wrapper subprocess. Dependencies appear only when setup completes.
import { mock, setSystemTime, spyOn } from 'bun:test';
import { execFileSync, type ExecFileSyncOptions } from 'node:child_process';
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const scenario = process.env.MCP_SETUP ?? process.argv[2];
if (process.env.HTTPS_PROXY) throw new Error('The wrapper loaded the proxy written during setup');
if (scenario !== 'checkout' && !existsSync('.t3')) {
  mkdirSync('.t3', { mode: 0o700 });
  writeFileSync('.t3/setup-running', '');
}

setSystemTime(new Date('2026-01-03T11:00:00+01:00'));
let elapsed = 0;
const clock = spyOn(performance, 'now').mockImplementation(() => elapsed);
if (scenario === 'write-error')
  mock.module('node:fs', () => ({
    writeFileSync() {
      throw new Error('private storage failure');
    },
  }));
if (scenario === 'spawn-error')
  spyOn(Bun, 'spawn').mockImplementation(() => {
    throw new Error('private spawn error');
  });
if (scenario === 'late-git') {
  // Spend part of the budget before Git starts, then return valid paths after the client gave up.
  clock.mockImplementationOnce(() => 0);
  elapsed = 1_250;
  const execute = execFileSync;
  mock.module('node:child_process', () => ({
    execFileSync(file: string, args: string[], options: ExecFileSyncOptions) {
      const output = execute(file, args, options);
      writeFileSync('.t3/git-budget', JSON.stringify([options.timeout, options.killSignal]));
      elapsed = 31_000;
      return output;
    },
  }));
}
spyOn(Bun, 'sleep').mockImplementation((milliseconds) => {
  if (scenario === 'checkout' || elapsed >= 30_000) throw new Error('Unexpected setup wait');
  elapsed += Number(milliseconds);
  if (scenario === 'queued') {
    if (elapsed >= 185_000) writeFileSync('.t3/setup-done', '');
  } else if (elapsed >= 16_000 && scenario !== 'stuck') {
    if (scenario === 'done') {
      // The restarted process has no --preload flag. Check its environment too.
      writeFileSync('bunfig.toml', `preload = [${JSON.stringify(import.meta.path)}]\n`);
      writeFileSync('.env.local', 'HTTPS_PROXY=http://example.invalid\n');
      symlinkSync(resolve(import.meta.dir, '../../../node_modules'), 'node_modules', 'dir');
    }
    writeFileSync(`.t3/setup-${scenario}`, '');
  }
  return Promise.resolve();
});
