// Preloaded in the wrapper subprocess. Dependencies appear only when setup completes.
import { spyOn } from 'bun:test';
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const scenario = process.argv[2];
if (process.env.HTTPS_PROXY) throw new Error('The wrapper loaded the proxy written during setup');
if (scenario !== 'checkout' && !existsSync('.t3')) {
  mkdirSync('.t3');
  writeFileSync('.t3/setup-running', '');
}

let elapsed = 0;
spyOn(performance, 'now').mockImplementation(() => elapsed);
spyOn(Bun, 'sleep').mockImplementation((milliseconds) => {
  if (scenario === 'checkout' || elapsed >= 30_000) throw new Error('Unexpected setup wait');
  elapsed += Number(milliseconds);
  if (elapsed >= 16_000 && scenario !== 'stuck') {
    if (scenario === 'done') {
      writeFileSync('.env.local', 'HTTPS_PROXY=http://example.invalid\n');
      symlinkSync(resolve(import.meta.dir, '../../../node_modules'), 'node_modules', 'dir');
    }
    writeFileSync(`.t3/setup-${scenario}`, '');
  }
  return Promise.resolve();
});
