// Rule test: a machine runs one local Supabase stack. `supabase start` for any other project id is
// refused (lib/testing/runner/second-stack.ts); a start that reaches the shared stack passes.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { secondStackRefusal } from './second-stack';
import { temporaryDirectory } from '../temporary-directory';

const repositoryRoot = resolve(import.meta.dir, '../../..');
const SHARED = 'werkflow-app';
const base = temporaryDirectory('werkflow-second-stack-');

/** A folder with a Supabase config; `projectId` undefined leaves the id out, as a hand-written config may. */
function stackFolder(name: string, projectId?: string): string {
  const folder = join(base, name);
  mkdirSync(join(folder, 'supabase', 'migrations'), { recursive: true });
  writeFileSync(
    join(folder, 'supabase', 'config.toml'),
    `# project_id = "commented-out"\n${projectId === undefined ? '' : `project_id = "${projectId}"\n`}[api]\nport = 54321\n`,
  );
  return folder;
}
const scratch = stackFolder('scratch-copy', 'scratch-types');
const worktree = stackFolder('worktree', SHARED);
const unnamed = stackFolder('unnamed-stack');

const refusal = (command: string, cwd: string, environment: Record<string, string> = {}) =>
  secondStackRefusal(command, cwd, SHARED, environment);

// 2026-11-11: a second stack held 2 GiB on the PC beside 18 agents and no gate saw it start.
test('a start of another stack is refused in every form an agent types', () => {
  const refused: [string, string][] = [
    ['supabase start', scratch],
    ['bunx supabase@2.48.3 start', scratch],
    ['supabase db start', scratch],
    [`bunx supabase start --workdir ${scratch}`, repositoryRoot],
    [`bunx supabase --workdir ${scratch} start`, repositoryRoot],
    [`bunx supabase --workdir=${scratch} start`, repositoryRoot],
    [`bunx supabase start --workdir ${scratch}/supabase/migrations`, repositoryRoot],
    [`SUPABASE_WORKDIR=${scratch} bunx supabase start`, repositoryRoot],
    [`env SUPABASE_WORKDIR=${scratch} supabase start`, repositoryRoot],
    [`cd ${base} && cd scratch-copy && supabase start`, repositoryRoot],
    [`(cd ${scratch}; supabase start)`, repositoryRoot],
    // The variable set on a shell around the start, or exported before it, is in force for it.
    [`SUPABASE_WORKDIR=${scratch} bash -lc 'supabase start'`, repositoryRoot],
    [`export SUPABASE_WORKDIR=${scratch}; bunx supabase start`, repositoryRoot],
    [`export SUPABASE_WORKDIR=${scratch} && bash -c 'supabase db start'`, repositoryRoot],
    [`SUPABASE_WORKDIR=${scratch}; export SUPABASE_WORKDIR; supabase start`, repositoryRoot],
    // A global flag's value is no subcommand: `json` does not hide `start`.
    [`supabase --output json start --workdir ${scratch}`, repositoryRoot],
    ['supabase -o json start', scratch],
    ['bunx supabase --profile supabase --debug start', scratch],
    ['supabase --network-id scratch-net db start', scratch],
    ['supabase --dns-resolver https db --output yaml start', scratch],
    ['supabase start', unnamed],
  ];
  for (const [command, cwd] of refused) {
    const reason = refusal(command, cwd);
    expect([command, reason?.startsWith('Refused: this would start a second local Supabase stack')]).toEqual([
      command,
      true,
    ]);
  }
  const reason = refusal('bunx supabase start', scratch);
  expect(reason).toContain('`scratch-types`, beside the shared `werkflow-app` stack');
  expect(reason).toContain('bun run test:verify --group <id>');
});

test('the variable in the environment of the agent counts, and the flag wins over it', () => {
  expect(refusal('bunx supabase start', repositoryRoot, { SUPABASE_WORKDIR: scratch })).toBeDefined();
  expect(
    refusal(`bunx supabase start --workdir ${worktree}`, repositoryRoot, { SUPABASE_WORKDIR: scratch }),
  ).toBeUndefined();
  expect(
    refusal(`SUPABASE_WORKDIR=${worktree} bunx supabase start`, repositoryRoot, {
      SUPABASE_WORKDIR: scratch,
    }),
  ).toBeUndefined();
  // The flag also wins over an assignment in front of the start.
  expect(
    refusal(`SUPABASE_WORKDIR=${worktree} bunx supabase start --workdir ${scratch}`, repositoryRoot),
  ).toBeDefined();
  // The assignment nearest the start wins over the ones around it.
  expect(
    refusal(
      `SUPABASE_WORKDIR=${scratch} bash -c 'SUPABASE_WORKDIR=${worktree} supabase start'`,
      repositoryRoot,
    ),
  ).toBeUndefined();
  expect(
    refusal(
      `export SUPABASE_WORKDIR=${worktree}; SUPABASE_WORKDIR=${scratch} supabase start`,
      repositoryRoot,
    ),
  ).toBeDefined();
});

test('the hook refuses a second stack and passes the shared one, a non-shell call and an unreadable call', () => {
  const run = (input: string) =>
    spawnSync(process.execPath, [resolve(repositoryRoot, '.claude/hooks/refuse-second-stack.ts')], {
      input,
      encoding: 'utf8',
      env: { ...process.env, SUPABASE_WORKDIR: '' },
    });
  const shell = (command: string, cwd: string) =>
    run(JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd }));
  const refused = shell('bunx supabase start', scratch);
  expect(refused.status).toBe(2);
  expect(refused.stderr).toContain('second local Supabase stack, `scratch-types`');
  expect(shell(`cd ${scratch} && bunx supabase start`, repositoryRoot).status).toBe(2);
  expect(shell('bunx supabase start', repositoryRoot).status).toBe(0);
  expect(shell('bunx supabase status', scratch).status).toBe(0);
  expect(
    run(JSON.stringify({ tool_name: 'Read', tool_input: { file_path: `${scratch}/supabase/config.toml` } }))
      .status,
  ).toBe(0);
  expect(run('not json').status).toBe(0);
});
