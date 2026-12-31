// Rule test: a lead starts a thread on its own machine only while the machine has room for it
// (lib/testing/runner/child-start.ts); a thread placed on another machine passes.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { childStartRefusal } from './child-start';
import { admission } from './machine-room';
import { temporaryDirectory } from '../temporary-directory';

const repositoryRoot = resolve(import.meta.dir, '../../..');
const GIB = 1024 ** 3;
const MAC = 'environment:mac-studio';
// This machine's own environment id, as the hook reads it from T3's data directory.
const HERE = 'environment:pc';

// PreToolUse payloads in the shape both agent tools send (`tool_name`, `tool_input`, `cwd`), with the
// arguments of T3 Code's own tool schemas. Claude names the server `t3-code`, Codex `t3_code`.
const payload = (tool_name: string, tool_input: unknown) => ({
  session_id: 'a1',
  hook_event_name: 'PreToolUse',
  cwd: repositoryRoot,
  tool_name,
  tool_input,
});
const delegate = (target?: object) =>
  payload('mcp__t3-code__delegate_task', {
    task: 'Build the thing.',
    title: 'Build',
    role: 'implementation',
    isolation: 'worktree',
    ...(target && { target }),
  });
const launch = (environmentId?: string) =>
  payload('mcp__t3_code__t3_thread_launch', {
    title: 'Review',
    message: 'Review the PR.',
    workspaceStrategy: { type: 'worktree', baseRef: 'origin/main', startFromOrigin: true },
    delegatedFrom: { environmentId: HERE, threadId: 't1', title: 'Lead' },
    ...(environmentId && { environmentId }),
  });
const create = (...targets: (object | undefined)[]) =>
  payload('mcp__t3-code__create_threads', {
    threads: targets.map((target, index) => ({
      title: `Thread ${index}`,
      prompt: 'Go.',
      ...(target && { target }),
    })),
  });

test('several threads in one call each cost an agent', () => {
  // 9 GiB fits two threads (8.56 needed) and not four (9.56).
  const room = { available: 9 * GIB, floor: 1.56 * GIB, blocked: null, alerted: false };
  const measured = (threads: number) =>
    admission('thread', { room: { ...room, load: 2, cores: 14, normalLoad: 21 } }, [], threads);
  expect(childStartRefusal(create(undefined, undefined), measured, HERE)).toBeUndefined();
  expect(childStartRefusal(create(undefined, undefined, undefined, undefined), measured, HERE)).toContain(
    'no room to start 4 threads',
  );
  // Only the threads placed here count, and one of them is enough to measure the whole call.
  const full = (threads: number) =>
    admission(
      'thread',
      { room: { ...room, available: GIB, load: 2, cores: 14, normalLoad: 21 } },
      [],
      threads,
    );
  expect(childStartRefusal(create(undefined, { environmentId: MAC }), full, HERE)).toContain(
    'no room to start a thread',
  );
  expect(
    childStartRefusal(create(undefined, { environmentId: MAC }, { environmentId: HERE }), full, HERE),
  ).toContain('no room to start 2 threads');
  // A batch the guard cannot read is a local start, never a pass.
  expect(
    childStartRefusal(payload('mcp__t3-code__create_threads', { threads: 'many' }), full, HERE),
  ).toContain('no room to start a thread');
});

const scratch = temporaryDirectory('werkflow-child-start-');

test('the hook refuses a local start without room or without a reading, and passes one with room or placed elsewhere', () => {
  // The stub names its own normal line, so the machine's real load never decides: 1000 per core
  // admits any load, 0 refuses every one.
  const watch = (name: string, available: number, normalPerCore = 1000): string => {
    const script = join(scratch, `${name}.py`);
    writeFileSync(
      script,
      `CLEAR_LOAD_PER_CORE = ${normalPerCore}\nprint('{"available": ${available * GIB}, "floor": ${1.56 * GIB}, "blocked": null, "alerted": false, "watching": true}')\n`,
    );
    return script;
  };
  const t3Home = join(scratch, 'hook-t3-home');
  mkdirSync(join(t3Home, 'userdata'), { recursive: true });
  writeFileSync(join(t3Home, 'userdata', 'environment-id'), `${HERE}\n`);
  const run = (input: string, loadWatch: string, home = t3Home) =>
    spawnSync(
      process.execPath,
      [resolve(repositoryRoot, '.claude/hooks/refuse-child-start-without-room.ts')],
      {
        input,
        encoding: 'utf8',
        env: {
          ...process.env,
          WERKFLOW_LOAD_WATCH: loadWatch,
          WERKFLOW_HEAVY_SLOT_DIR: join(scratch, 'slots'),
          T3CODE_HOME: home,
        },
      },
    );
  const full = watch('full', 2);
  const roomy = watch('roomy', 12);
  const busy = watch('busy', 12, 0);
  const absent = join(scratch, 'absent.py');

  const refused = run(JSON.stringify(delegate()), full);
  expect(refused.status).toBe(2);
  expect(refused.stderr).toContain('Refused: this machine has no room to start a thread. 2.0 GiB available');
  expect(run(JSON.stringify(delegate()), roomy).status).toBe(0);
  expect(run(JSON.stringify(create(undefined, undefined)), roomy).status).toBe(0);
  expect(run(JSON.stringify(delegate({ environmentId: MAC })), full).status).toBe(0);
  expect(run(JSON.stringify(delegate({ environmentId: HERE })), full).status).toBe(2);
  // Without this machine's id, a start named for the Mac is measured here too.
  expect(
    run(JSON.stringify(delegate({ environmentId: MAC })), full, join(scratch, 'no-t3-home')).status,
  ).toBe(2);
  expect(
    run(JSON.stringify(delegate({ environmentId: MAC })), roomy, join(scratch, 'no-t3-home')).status,
  ).toBe(0);
  const loaded = run(JSON.stringify(delegate()), busy);
  expect(loaded.status).toBe(2);
  expect(loaded.stderr).toContain("a thread needs it under 0.0, the load watch's normal line.");
  expect(run(JSON.stringify(delegate({ environmentId: MAC })), busy).status).toBe(0);

  const unwatched = run(JSON.stringify(launch()), absent);
  expect(unwatched.status).toBe(2);
  expect(unwatched.stderr).toContain("This machine's memory is not measured");
  expect(run(JSON.stringify(launch(MAC)), absent).status).toBe(0);

  for (const unreadable of ['not json', '{}', '[]', '{"tool_input":{"task":"x"}}', '{"tool_name":7}']) {
    const refusedCall = run(unreadable, roomy);
    expect([unreadable, refusedCall.status]).toEqual([unreadable, 2]);
    expect(refusedCall.stderr).toContain('could not read the tool call');
  }
});
