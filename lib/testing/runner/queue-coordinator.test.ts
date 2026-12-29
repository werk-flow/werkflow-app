// Rule test: agents must explicitly queue every message to the configured coordinator.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import claude from '../../../.claude/settings.json';
import codex from '../../../.codex/hooks.json';
import { temporaryDirectory } from '../temporary-directory';

const root = resolve(import.meta.dir, '../../..');
const script = '.claude/hooks/queue-coordinator.ts';
const message = 'synthetic message that must stay private';
const allowed = { status: 0, stdout: '', stderr: '' };

function coordinatorHome() {
  const home = temporaryDirectory('queue-coordinator-');
  const idFile = join(home, 'code/werkflow-planning/ops/coordinator-thread-id');
  mkdirSync(dirname(idFile), { recursive: true });
  return { home, idFile };
}

for (const [agent, settings, tool] of [
  ['Claude', claude, 'mcp__t3-code__t3_thread_send'],
  ['Codex', codex, 'mcp__t3_code__t3_thread_send'],
] as const) {
  test(`${agent} requires explicit queue mode for the coordinator, including on another machine`, () => {
    const command = settings.hooks.PreToolUse.flatMap((entry) =>
      entry.hooks.map((hook) => hook.command),
    ).find((line) => line.includes(script));
    if (!command) throw new Error(`${agent} has no coordinator hook`);
    const { home, idFile } = coordinatorHome();
    writeFileSync(idFile, 'target-a\n');
    const run = (threadId: string, mode: unknown, environmentId?: string) =>
      spawnSync('sh', ['-c', command], {
        cwd: import.meta.dir,
        env: { NODE_ENV: 'test', HOME: home, PATH: process.env.PATH ?? '', CLAUDE_PROJECT_DIR: root },
        input: JSON.stringify({ tool_name: tool, tool_input: { threadId, mode, environmentId, message } }),
        encoding: 'utf8',
      });
    for (const mode of [undefined, 'auto', 'steer', 'restart', 'future', null]) {
      const result = run('target-a', mode, 'remote');
      expect(result.status).toBe(2);
      expect(result.stderr).toContain('t3_thread_send');
      expect(result.stderr).toContain('mode: "queue"');
      expect(result.stderr).not.toContain(message);
      expect(result.stderr).not.toContain('target-a');
      expect(result.stdout).toBe('');
    }
    expect(run('target-a', 'queue', 'remote')).toMatchObject(allowed);
    for (const mode of [undefined, 'auto', 'steer', 'restart', 'queue'])
      expect(run('target-b', mode)).toMatchObject(allowed);
    writeFileSync(idFile, 'target-b');
    expect(run('target-a', undefined)).toMatchObject(allowed);
    expect(run('target-b', undefined).status).toBe(2);
  });
}

test('the standalone hook passes other tools and sends without a usable coordinator ID', () => {
  const { home, idFile } = coordinatorHome();
  const copy = join(home, 'queue-coordinator.ts');
  copyFileSync(resolve(root, script), copy);
  const run = (tool = 'mcp__t3_code__t3_thread_send') =>
    spawnSync(process.execPath, ['--no-env-file', copy], {
      cwd: dirname(idFile),
      env: { NODE_ENV: 'test', HOME: home },
      input: JSON.stringify({ tool_name: tool, tool_input: { threadId: 'target-a', message } }),
      encoding: 'utf8',
    });
  expect(run()).toMatchObject(allowed);
  mkdirSync(idFile);
  expect(run()).toMatchObject(allowed);
  renameSync(idFile, join(home, 'unreadable'));
  writeFileSync(idFile, ' \n');
  expect(run()).toMatchObject(allowed);
  writeFileSync(idFile, 'target-a');
  expect(run().status).toBe(2);
  expect(run('mcp__t3_code__t3_thread_read')).toMatchObject(allowed);
  expect(run('mcp__other__t3_thread_send')).toMatchObject(allowed);
});
