// Rule test: the shared local stack is main at some commit. The sync applies only what main has and
// the stack lacks, refuses a stack that holds anything main lacks, and the ledger trigger admits no
// writer but the sync. A schema change committed outside the sync refuses the sync and every local
// plan that reads the stack, naming its object, session and time.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { migrationDrift, sqlShape } from './migration-drift';

import {
  GUARD_QUERY,
  GUARD_SQL,
  RESET_CONFIRMATION,
  SYNC_OPTIONS,
  localSchemaChangeRefusal,
  syncDecision,
  withoutStackGuard,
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

test('a pending main migration older than the latest ledger entry still needs applying', () => {
  const tree = [
    { version: '20261101000000', name: 'a', sql: 'select 1;' },
    { version: '20261102000000', name: 'b', sql: 'select 2;' },
  ];
  const decision = syncDecision(
    migrationDrift(tree, [{ version: '20261102000000', name: 'b', statements: ['select 2'] }]),
    [],
  );
  expect(decision).toEqual({ kind: 'behind', pending: ['a'] });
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
  // Postgres reports some changes without an identity.
  const defaults = { ...pasted, commandTag: 'ALTER DEFAULT PRIVILEGES', objectIdentity: null };
  expect(syncDecision(none, [defaults]).kind).toBe('ahead');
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

test('a stack without a guard trigger, or with an older or disabled one, gets them again', () => {
  // The truncate trigger also stops `supabase migration down`, which empties the ledger with every schema.
  expect(GUARD_QUERY).toContain(
    "tgname in ('werkflow_main_only', 'werkflow_main_only_truncate') and tgenabled = 'O') = 2",
  );
  expect(GUARD_QUERY).toContain(
    "evtname in ('werkflow_record_ddl', 'werkflow_record_drop') and evtenabled = 'A') = 2",
  );
  // A stack holding an older record function reinstalls this one on its next sync.
  expect(GUARD_QUERY).toMatch(
    /to_regprocedure\('supabase_migrations\.werkflow_record_ddl\(\)'\) and md5\(prosrc\) = '[0-9a-f]{32}'/,
  );
});

// Each decision reads the record: with an empty one in its place a changed schema passes as main.
test('the sync decides on the ledger and the record each time, and writes in its own session', () => {
  const script = read('scripts/local-stack.ts');
  expect(script).toContain('sql(GUARD_SQL, SYNC_OPTIONS)');
  const [, setting, value] = /current_setting\('([^']+)', true\) = '([^']+)'/.exec(GUARD_SQL) ?? [];
  expect(SYNC_OPTIONS).toBe(`-c ${setting}=${value}`);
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

/** The titles pg_dump gives the entries of each object GUARD_SQL creates; an unknown kind fails. */
function guardDumpTitles(): string[] {
  const schema = 'Schema: supabase_migrations';
  return [...GUARD_SQL.matchAll(/^\s*create (?:or replace )?(.+)$/gm)].flatMap(([, created = '']) => {
    const [, routine] = /^function supabase_migrations\.(\w+\(\)) /.exec(created) ?? [];
    if (routine)
      return [`${routine}; Type: FUNCTION; ${schema}`, `FUNCTION ${routine}; Type: ACL; ${schema}`];
    const [, table] = /^table if not exists supabase_migrations\.(\w+) \($/.exec(created) ?? [];
    if (table)
      return [
        `${table}; Type: TABLE; ${schema}`,
        `${table}_id_seq; Type: SEQUENCE; ${schema}`,
        `${table} ${table}_pkey; Type: CONSTRAINT; ${schema}`,
      ];
    const [, trigger, on] = /^trigger (\w+) .* on supabase_migrations\.(\w+)$/.exec(created) ?? [];
    if (trigger) return [`${on} ${trigger}; Type: TRIGGER; ${schema}`];
    const [, eventTrigger] = /^event trigger (\w+) /.exec(created) ?? [];
    if (eventTrigger) return [`${eventTrigger}; Type: EVENT TRIGGER; Schema: -`];
    throw new Error(`withoutStackGuard does not know this object of the guard: ${created}`);
  });
}

// The recovery rehearsal loads the stack's schema into a database of its own. A guard object left in
// it stops the rehearsal; a product object left out would hide a fault the restore must show.
test('a dump of the stack loses every object the guard installs, and keeps every other one', () => {
  const entry = (title: string) => `--\n-- Name: ${title}; Owner: postgres\n--\n\nSELECT '${title}';\n\n\n`;
  const product = [
    'schema_migrations; Type: TABLE; Schema: supabase_migrations',
    'werkflow_record_ddl(); Type: FUNCTION; Schema: public',
    'jobs werkflow_main_only; Type: TRIGGER; Schema: public',
    'refuse_product_ddl; Type: EVENT TRIGGER; Schema: -',
  ];
  const guard = guardDumpTitles();
  expect(guard).not.toBeEmpty();
  const dump = (titles: string[]) =>
    `--\n-- PostgreSQL database dump\n--\n\n\\restrict key\n\n${titles.map(entry).join('')}--\n-- PostgreSQL database dump complete\n--\n\n\\unrestrict key\n`;
  // The guard's last entry ends the dump, as the event trigger does in the stack's.
  const mixed = [...product.slice(0, 2), ...guard.slice(0, 5), ...product.slice(2), ...guard.slice(5)];
  expect(withoutStackGuard(dump(mixed))).toBe(dump(product));
});
