// Rule test: no thread starts on this machine's Codex account while it is at its usage limit
// (lib/testing/runner/codex-limit.ts); T3 would hold it in `starting` without an error.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';
import { startsCodexHere } from './child-start';
import { codexLimitRefusal, readCodexLimits } from './codex-limit';

const HERE = 'environment:pc';
const MAC = 'environment:mac-studio';

// Codex 0.179.0's reply on 2026-12-25, while three reviews hung in `starting`.
const used = {
  ordinaryUsageAllowed: false,
  rateLimits: {
    primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: 1_798_189_888 },
    secondary: { usedPercent: 79, windowDurationMins: 10_080, resetsAt: 1_798_704_625 },
  },
};

test('an account at its limit refuses with the reset of the window that is used up', () => {
  expect(codexLimitRefusal(used)).toContain('at its usage limit until 2026-12-25T09:11:28.000Z.');
  const week = { ...used.rateLimits.secondary, usedPercent: 100 };
  expect(codexLimitRefusal({ ...used, rateLimits: { ...used.rateLimits, secondary: week } })).toContain(
    'until 2026-12-31',
  );
});

test('an account with room passes, and so does a missing or unknown answer', () => {
  expect(codexLimitRefusal({ ...used, ordinaryUsageAllowed: true })).toBeUndefined();
  for (const answer of [undefined, null, {}, 'limit']) expect(codexLimitRefusal(answer)).toBeUndefined();
});

test("only a start on this machine's Codex account asks for its limit", () => {
  const starts = (tool: string, tool_input: unknown) =>
    startsCodexHere({ tool_name: `mcp__t3-code__${tool}`, tool_input }, HERE);
  const codex = { providerInstanceId: 'codex' };
  expect(starts('delegate_task', { target: codex })).toBe(true);
  expect(starts('delegate_task', { target: { ...codex, environmentId: HERE } })).toBe(true);
  expect(starts('delegate_task', { target: { ...codex, environmentId: MAC } })).toBe(false);
  expect(starts('delegate_task', { target: { providerInstanceId: 'claudeAgent' } })).toBe(false);
  expect(starts('delegate_task', {})).toBe(false);
  // Without this machine's own id a named environment may be another machine with another account.
  const named = {
    tool_name: 'mcp__t3-code__delegate_task',
    tool_input: { target: { ...codex, environmentId: MAC } },
  };
  expect(startsCodexHere(named, undefined)).toBe(false);
  expect(starts('create_threads', { threads: [{}, { target: codex }] })).toBe(true);
  expect(starts('create_threads', { threads: [{ target: { ...codex, environmentId: MAC } }] })).toBe(false);
  expect(starts('t3_thread_launch', { modelSelection: { instanceId: 'codex' } })).toBe(true);
  expect(starts('t3_thread_launch', { modelSelection: { instanceId: 'codex' }, environmentId: MAC })).toBe(
    false,
  );
});

const directory = temporaryDirectory('werkflow-codex-limit-');
function program(name: string, source: string): string {
  const path = join(directory, name);
  writeFileSync(path, `#!${process.execPath}\n${source}`);
  chmodSync(path, 0o755);
  return path;
}
/** An app server that also prints a line that is no JSON, and answers the limit with `result`. */
const appServer = (result: object) => `for await (const line of console) {
  const { id, method } = JSON.parse(line);
  console.log('starting');
  if (method === 'initialize') console.log(JSON.stringify({ id, result: {} }));
  if (method === 'account/rateLimits/read')
    console.log(JSON.stringify({ id, result: ${JSON.stringify(result)} }));
}`;

test("the reader speaks the app server's protocol, and a server that is missing or ends gives no answer", async () => {
  expect(await readCodexLimits(program('server', appServer({ asked: true })))).toEqual({ asked: true });
  expect(await readCodexLimits(program('ends', 'process.exit(1);'))).toBeUndefined();
  expect(await readCodexLimits(join(directory, 'missing'))).toBeUndefined();
});

test('the hook refuses a review on the used-up account with exit code 2', () => {
  program('codex', appServer(used));
  const hook = spawnSync(
    process.execPath,
    [resolve(import.meta.dir, '../../..', '.claude/hooks/refuse-child-start-without-room.ts')],
    {
      input: JSON.stringify({
        tool_name: 'mcp__t3-code__delegate_task',
        tool_input: { target: { providerInstanceId: 'codex' } },
      }),
      env: { ...process.env, PATH: `${directory}:${process.env.PATH ?? ''}` },
      encoding: 'utf8',
    },
  );
  expect(hook.stderr).toStartWith("Refused: this machine's Codex account is at its usage limit until");
  expect(hook.status).toBe(2);
});
