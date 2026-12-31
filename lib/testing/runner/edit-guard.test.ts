// Rule test: an agent edit to a proof input is refused while a verification run holds the workspace lock.
import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import {
  editedFiles,
  guardedInputs,
  refusalMessage,
  repositoryPath,
  resetsLocalStack,
  sharedStateCommand,
  stackResetRefusal,
  sourceRewritingCommand,
} from './edit-guard';

const root = '/work/werkflow-app';
const outsideProof = (path: string): boolean => path.startsWith('docs/') || path.startsWith('.agent-logs/');

test('commands that reset the stack or replace the build are named with their effect, mentions are not', () => {
  const shell = (command: string): string | undefined =>
    sharedStateCommand({ tool_name: 'Bash', tool_input: { command } })?.name;
  expect(shell('supabase db reset')).toBe('supabase db reset');
  expect(shell('bash -lc "cd /work/app && supabase db reset"')).toBe('supabase db reset');
  expect(shell('cd app && bunx supabase stop')).toBe('supabase stop');
  expect(shell('bunx next build')).toBe('next build');
  expect(shell('git grep -n "supabase db reset" docs')).toBeUndefined();
  expect(shell('echo run supabase stop later')).toBeUndefined();
  expect(shell("cat >> notes.md <<'EOF'\nguard (supabase db reset, stop)\nEOF")).toBeUndefined();
  expect(shell('bun run build')).toBeUndefined();
  expect(shell('supabase status')).toBeUndefined();
  expect(
    sharedStateCommand({ tool_name: 'Write', tool_input: { command: 'supabase db reset' } }),
  ).toBeUndefined();
  const reset = sharedStateCommand({ tool_name: 'Bash', tool_input: { command: 'supabase db reset' } });
  expect(reset).toBeDefined();
  const message = refusalMessage({
    operation: 'independent verification groups',
    startedAt: '2026-10-08T08:00:00.000Z',
    inputs: [],
    ...(reset && { command: reset.name }),
    ...(reset?.effect !== undefined && { effect: reset.effect }),
  });
  expect(message).toContain('Running supabase db reset would rebuild the local database');
  expect(message).not.toContain('fingerprints');
});

test('a stack reset or stop is refused while another worktree holds the shared local stack', () => {
  const shell = (command: string) => ({ tool_name: 'Bash', tool_input: { command } });
  const holder = {
    operation: 'audit:lab:field',
    workspace: '/work/werkflow-app-thread-2',
    mode: 'exclusive',
    startedAt: '2026-10-25T10:00:00.000Z',
  };
  expect(resetsLocalStack(shell('supabase db reset'))).toBe(true);
  expect(resetsLocalStack(shell('bunx next build'))).toBe(false);
  const refusal = stackResetRefusal(shell('supabase db reset'), [holder]);
  expect(refusal).toContain(
    '"audit:lab:field" holds the shared local stack (exclusive, /work/werkflow-app-thread-2',
  );
  expect(refusal).not.toContain('workspace lock');
  expect(stackResetRefusal(shell('supabase stop'), [holder])).toContain(
    'would stop the local Supabase stack',
  );
  expect(stackResetRefusal(shell('supabase db reset'), [])).toBeUndefined();
  expect(stackResetRefusal(shell('bunx next build'), [holder])).toBeUndefined();
});
