// Rule test: the shared local stack is main at some commit. The sync applies only what main has and
// the stack lacks, refuses a stack that holds anything main lacks, and the ledger trigger admits no
// writer but the sync. A schema change committed outside the sync refuses the sync and every local
// plan that reads the stack, naming its object, session and time.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { changedCheckSteps } from '../runner/changed-check-run';
import { migrationDrift, sqlShape } from './migration-drift';

import {
  GUARD_QUERY,
  GUARD_SQL,
  MIGRATION_UP,
  RESET_CONFIRMATION,
  RESET_WARNING,
  SYNC_OPTIONS,
  localSchemaChangeRefusal,
  migrationUpFailure,
  resetRefusal,
  syncDecision,
} from './stack-sync';

const repositoryRoot = resolve(import.meta.dir, '../../..');
const read = (path: string) => readFileSync(resolve(repositoryRoot, path), 'utf8');
const none = { stackOnly: [], treeOnly: [], changed: [], unverified: [], unknownVersions: [] };
/** A function body committed into the shared stack from another worktree's psql. */
const pasted = {
  commandTag: 'CREATE FUNCTION',
  objectType: 'function',
  objectIdentity: 'public.save_billing_step(uuid, jsonb)',
  applicationName: 'psql',
  sessionRole: 'postgres',
  recordedAt: '2026-12-10T09:14:03.512+00:00',
};

test('a stack that matches main is current, and one that lacks merged migrations takes them', () => {
  expect(syncDecision(none, [])).toEqual({ kind: 'current' });
  expect(syncDecision({ ...none, treeOnly: ['merged_one', 'merged_two'] }, [])).toEqual({
    kind: 'behind',
    pending: ['merged_one', 'merged_two'],
  });
});

test('a stack that holds anything main lacks is refused, pending migrations or not', () => {
  const branch = syncDecision({ ...none, stackOnly: ['a_branch_migration'], treeOnly: ['merged_one'] }, []);
  expect(branch.kind).toBe('ahead');
  expect(branch.kind === 'ahead' && branch.lines.join('\n')).toContain('1 not on main: a_branch_migration');
  // A migration that changed in review after a branch applied it.
  const changed = syncDecision({ ...none, changed: ['reviewed_again'] }, []);
  expect(changed.kind === 'ahead' && changed.lines.join('\n')).toContain(
    "1 applied with other statements than main's: reviewed_again",
  );
  expect(changed.kind === 'ahead' && changed.lines.join('\n')).toContain('Reset the shared stack');
  // A row `supabase migration repair` wrote: nothing proves which SQL the stack ran.
  const repaired = syncDecision({ ...none, unverified: ['repaired'] }, []);
  expect(repaired.kind === 'ahead' && repaired.lines.join('\n')).toContain(
    '1 recorded without their statements, so unproven: repaired',
  );
  // main's migration applied before the merge under another version: same SQL, but the CLI
  // refuses main's next migration while the ledger holds a version with no file.
  const renumbered = syncDecision({ ...none, unknownVersions: ['20261107150000'] }, []);
  expect(renumbered.kind === 'ahead' && renumbered.lines.join('\n')).toContain(
    '1 recorded under versions main has no file for',
  );
});

// The merge queue lands migrations in merge order under authoring versions: main has A@v1 and B@v2,
// the stack applied B first. The CLI applies A only with --include-all.
test('a pending main migration older than the ledger newest is applied with --include-all', () => {
  const tree = [
    { version: '20261101000000', name: 'a', sql: 'select 1;' },
    { version: '20261102000000', name: 'b', sql: 'select 2;' },
  ];
  const decision = syncDecision(
    migrationDrift(tree, [{ version: '20261102000000', name: 'b', statements: ['select 2'] }]),
    [],
  );
  expect(decision).toEqual({ kind: 'behind', pending: ['a'] });
  expect(MIGRATION_UP).toEqual(['migration', 'up', '--include-all']);
  expect(read('scripts/local-stack.ts')).toContain('supabase(folder, MIGRATION_UP)');
});

// --include-all never covers a ledger version main has no file for: a branch's migration on the
// shared stack, which only the reset repairs.
test('a ledger version main has no file for still refuses, with the reset', () => {
  const tree = [{ version: '20261101000000', name: 'a', sql: 'select 1;' }];
  const decision = syncDecision(
    migrationDrift(tree, [{ version: '20261103000000', name: 'a', statements: ['select 1'] }]),
    [],
  );
  expect(decision.kind).toBe('ahead');
  const lines = decision.kind === 'ahead' ? decision.lines.join('\n') : '';
  expect(lines).toContain('1 recorded under versions main has no file for');
  expect(lines).toContain('Reset the shared stack');
  const failure = migrationUpFailure(['a']).join('\n');
  expect(failure).toContain('Remote migration versions not found in local migrations directory');
  expect(failure).toContain('Reset the shared stack');
  expect(failure).toContain('bunx supabase start, then bun run stack:sync');
});

// A stack that answered but whose ledger could not be read never passes check:changed.
test('a ledger the sync cannot read is a finding, not a stack at main', () => {
  const unreadable = syncDecision(undefined, []);
  expect(unreadable.kind).toBe('unreadable');
  expect(unreadable.kind === 'unreadable' && unreadable.lines.join('\n')).toContain(
    'its migration ledger could not be read',
  );
});

// The ledger reads as main, so only the record shows the change, and only the reset undoes it.
test('a schema change committed outside the sync refuses the sync, naming its object, session, time and the reset', () => {
  const decision = syncDecision(none, [pasted]);
  expect(decision.kind).toBe('ahead');
  const lines = decision.kind === 'ahead' ? decision.lines.join('\n') : '';
  expect(lines).toContain(
    'CREATE FUNCTION public.save_billing_step(uuid, jsonb) by postgres (psql) at 2026-12-10T09:14:03.512+00:00',
  );
  expect(lines).toContain(`bun run stack:reset -- ${RESET_CONFIRMATION}`);
  expect(lines).toContain('Reset the shared stack');
  // Pending migrations never hide it: applying them restores nothing the record names.
  expect(syncDecision({ ...none, treeOnly: ['merged_one'] }, [pasted]).kind).toBe('ahead');
  // A change Postgres reports without an identity names its object type.
  const defaults = syncDecision(none, [
    { ...pasted, commandTag: 'ALTER DEFAULT PRIVILEGES', objectType: 'TABLES', objectIdentity: null },
  ]);
  expect(defaults.kind === 'ahead' && defaults.lines.join('\n')).toContain(
    'ALTER DEFAULT PRIVILEGES TABLES by postgres (psql)',
  );
  const many = syncDecision(
    none,
    Array.from({ length: 7 }, () => pasted),
  );
  expect(many.kind === 'ahead' && many.lines.join('\n')).toContain(
    'and 2 more in supabase_migrations.werkflow_schema_changes',
  );
  const unreadable = syncDecision(none, undefined);
  expect(unreadable.kind === 'unreadable' && unreadable.lines.join('\n')).toContain(
    'its record of schema changes outside the sync could not be read',
  );
});

// The Mac's record of 2026-12-22: Realtime's first client made it create its publication.
test("a change of Supabase's own service role is no finding, and never hides a session's change", () => {
  const platform = {
    commandTag: 'CREATE PUBLICATION',
    objectType: 'publication',
    objectIdentity: 'supabase_realtime_messages_publication',
    applicationName: 'realtime_replication_connection',
    sessionRole: 'supabase_admin',
    recordedAt: '2026-12-22T20:39:39.337424+00:00',
  };
  expect(syncDecision(none, [platform]).kind).toBe('current');
  expect(localSchemaChangeRefusal(['sql:security'], {}, () => [platform])).toBeUndefined();
  const refusal = localSchemaChangeRefusal(['sql:security'], {}, () => [platform, pasted]);
  expect(refusal).toContain('holds 1 schema changes');
  expect(refusal).toContain('by postgres (psql)');
  expect(refusal).not.toContain('supabase_realtime_messages_publication');
});

test('a local plan that reads the shared stack is refused while the record holds a change, and only then', () => {
  const recorded = () => [pasted];
  for (const group of ['sql:security', 'golden:p1-01', 'audit:lab:office'])
    expect(localSchemaChangeRefusal(['unit:all', group], {}, recorded), group).toContain(
      'CREATE FUNCTION public.save_billing_step(uuid, jsonb) by postgres (psql)',
    );
  expect(localSchemaChangeRefusal(['sql:security'], {}, () => [])).toBeUndefined();
  expect(localSchemaChangeRefusal(['sql:security'], {}, () => undefined)).toContain('could not be read');
  // A plan that never reads the stack, and CI and Boat, whose stacks are fresh, never read the record.
  const unread = () => {
    throw new Error('the record was read');
  };
  expect(localSchemaChangeRefusal(['unit:all', 'static:lint'], {}, unread)).toBeUndefined();
  expect(localSchemaChangeRefusal(['sql:security'], { CI: 'true' }, unread)).toBeUndefined();
  expect(localSchemaChangeRefusal(['sql:security'], { WERKFLOW_BOAT_MACHINE: '1' }, unread)).toBeUndefined();
  expect(read('scripts/verify.ts')).toContain('localSchemaChangeRefusal(fresh)');
});

test('the ledger trigger refuses every write but the sync session and names the sanctioned commands', () => {
  // Rows and a truncate, in one transaction, admitted only under the sync's session setting.
  expect(GUARD_SQL).toContain('before insert or update or delete on supabase_migrations.schema_migrations');
  expect(GUARD_SQL).toContain('before truncate on supabase_migrations.schema_migrations');
  expect(GUARD_SQL).toContain("current_setting('werkflow.stack_sync', true) = 'main'");
  expect(SYNC_OPTIONS).toBe('-c werkflow.stack_sync=main');
  expect(GUARD_SQL).toContain('bun run types:generate -- --local');
  expect(GUARD_SQL).toContain('bun run stack:sync');
  // The message sits inside a single-quoted SQL literal.
  expect(GUARD_SQL).toContain("main''s migrations");
  expect(GUARD_QUERY).toContain("'werkflow_main_only', 'werkflow_main_only_truncate'");
});

// The sync's own DDL, the triggers' installation and main's migrations, runs in the sync's session,
// which the record skips (supabase/tests/shared_stack_ledger_guard.sql proves the skip).
test('the record trigger skips the sync session and keeps firing, and the sync installs it in that session', () => {
  expect(GUARD_SQL).toContain(
    'on ddl_command_end execute function supabase_migrations.werkflow_record_ddl()',
  );
  // Drops reach the record through sql_drop: ddl_command_end lists no dropped object.
  expect(GUARD_SQL).toContain(
    'create event trigger werkflow_record_drop on sql_drop execute function supabase_migrations.werkflow_record_ddl()',
  );
  expect(GUARD_SQL).toContain('alter event trigger werkflow_record_ddl enable always');
  expect(GUARD_SQL).toContain('alter event trigger werkflow_record_drop enable always');
  expect(GUARD_SQL).toContain("where command.schema_name is distinct from 'pg_temp'");
  expect(GUARD_QUERY).toContain(
    "evtname in ('werkflow_record_ddl', 'werkflow_record_drop') and evtenabled = 'A') = 2",
  );
  // A stack holding an older record function reinstalls this one on its next sync.
  expect(GUARD_QUERY).toMatch(
    /to_regprocedure\('supabase_migrations\.werkflow_record_ddl\(\)'\) and md5\(prosrc\) = '[0-9a-f]{32}'/,
  );
  const script = read('scripts/local-stack.ts');
  expect(script).toContain('sql(GUARD_SQL, SYNC_OPTIONS)');
  expect(script).toContain('PGOPTIONS: SYNC_OPTIONS');
  expect(script.match(/syncDecision\(readMigrationDrift\(folder\), readStackDdl\(\)\)/g)).toHaveLength(3);
});

// supabase/tests/shared_stack_ledger_guard.sql proves the trigger in rolled-back SQL; it must
// prove this trigger, statement for statement.
test('the rolled-back SQL test installs exactly the trigger the sync installs', () => {
  const guard = GUARD_SQL.trim()
    .replace(/^begin;/, '')
    .replace(/commit;$/, '');
  expect(sqlShape(read('supabase/tests/shared_stack_ledger_guard.sql'))).toContain(sqlShape(guard));
});

test('a reset names what it destroys and whom it would hit', () => {
  expect(RESET_WARNING.join('\n')).toContain(`bun run stack:reset -- ${RESET_CONFIRMATION}`);
  expect(RESET_WARNING.join('\n')).toContain('retained test worlds');
  const refusal = resetRefusal([
    { operation: 'audit:lab', workspace: '/work/a', mode: 'exclusive', startedAt: '2026-11-12T08:00:00Z' },
  ]);
  expect(refusal.join('\n')).toContain('"audit:lab" (exclusive, /work/a, started 2026-11-12T08:00:00Z)');
});

// The stack follows main on every machine without a step of its own: the two commands every
// checkout runs call the sync, and neither waits for a run that holds the stack.
test('check:changed and the worktree setup run the sync without waiting', () => {
  expect(read('scripts/check-changed.ts')).toContain('runChangedCheck(changedCheckSteps(');
  const steps = changedCheckSteps(
    { formatted: [], linted: [], auditsDependencies: false, unitTests: [] },
    'bun',
  );
  expect(steps.find(({ name }) => name === 'shared stack')?.command).toEqual([
    'bun',
    'scripts/local-stack.ts',
    'sync',
    '--no-wait',
  ]);
  expect(read('scripts/setup-worktree.ts')).toContain("'scripts/local-stack.ts', 'sync', '--no-wait'");
  const scripts = read('package.json');
  expect(scripts).toContain('"stack:sync": "bun scripts/local-stack.ts sync"');
  expect(scripts).toContain('"stack:reset": "bun scripts/local-stack.ts reset"');
});
