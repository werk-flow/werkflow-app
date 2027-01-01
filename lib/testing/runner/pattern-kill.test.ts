// Rule test: an agent stops only explicit processes, never other agents' runs discovered by pattern.
import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { patternKillRefusal } from './pattern-kill';

const refused = [
  'pkill bun',
  'killall bun',
  'pgrep verify | xargs kill',
  'ps aux | grep verify | xargs kill',
  'kill $(pgrep verify)',
  'pid=$(pgrep verify); kill "$pid"',
  'command pkill bun',
  'kill 123 "$other"',
  'kill -- -1',
  'kill -TERM 0',
  'pgrep verify | xargs -rn 1 kill',
  'pgrep verify | xargs -rn1 kill',
  'pgrep verify | xargs -reI kill',
  'pgrep verify | xargs --replace kill {}',
  'pgrep verify | xargs -n 1 command kill',
  'pgrep verify | xargs -I {} kill {}',
  'pgrep verify | kill',
  'builtin kill "$pid"',
  '> /dev/null pkill bun',
  'kill -TERM -1 123',
  'kill 2147483648',
  'run & pid=$!; read pid; kill "$pid"',
  'run & pid=$!; pid=$! marker=1 & kill "$pid"',
  `pid="$!"'' & kill "$pid"`,
  'pid=$! & kill "$pid"',
  '(pid=$!); kill "$pid"',
  'false && pid=$!; kill "$pid"',
  "cat <<$'EOF'\nbody\nEOF\npkill bun",
];

test('process discovery and unrecorded kill targets are refused', () => {
  for (const command of refused) expect(patternKillRefusal(command), command).toContain("other agents' runs");
});

test('the Bash hook enforces refusals with exit 2 and accepts other input', () => {
  const script = resolve(import.meta.dir, '../../../.claude/hooks/refuse-pattern-kill.ts');
  const call = (input: string) =>
    Bun.spawnSync({
      cmd: [process.execPath, script],
      stdin: Buffer.from(input),
      stdout: 'pipe',
      stderr: 'pipe',
    });
  const bash = (command: string) => call(JSON.stringify({ tool_name: 'Bash', tool_input: { command } }));
  const stopped = bash('pkill bun');
  expect(stopped.exitCode, stopped.stderr.toString()).toBe(2);
  expect(stopped.stderr.toString()).toContain("tool's own stop");
  for (const command of ['kill 123', 'run & pid=$!; kill "$pid"', "cat <<'EOF'\npkill bun\nEOF"]) {
    const result = bash(command);
    expect(result.exitCode, `${command}: ${result.stderr.toString()}`).toBe(0);
  }
});
