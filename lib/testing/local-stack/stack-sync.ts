import { createHash } from 'node:crypto';

import {
  type MigrationDrift,
  STACK_DDL_TABLE,
  type StackDdl,
  readStackDdl,
  readsSharedStack,
} from './migration-drift';

// The local stack every worktree of a workstation shares is main at some commit: it holds main's
// merged migrations and nothing else (docs/technical/environments.md, "The migration rule").
// `bun run stack:sync` (scripts/local-stack.ts) is the one writer of its migration ledger: it
// applies origin/main's pending migrations under the exclusive stack lock and refuses a stack that
// holds anything main lacks. A trigger on the ledger keeps every other writer out, whatever shell,
// tool or branch it comes from. An event trigger records every other schema change committed
// outside the sync, which the ledger cannot show. This module holds both and the sync's decisions.

/**
 * The session setting only the sync opens its connection with. The Supabase CLI builds its
 * connection through pgx, which reads PGOPTIONS, so the sync passes it in the environment.
 */
export const SYNC_OPTIONS = '-c werkflow.stack_sync=main';

const REFUSAL =
  "Refused: this local stack is shared by every worktree and takes only main's migrations, through bun run stack:sync. " +
  'A branch migration never runs here: bun run types:generate -- --local writes its types and bun run test:verify tests it, ' +
  'and neither changes this database (docs/technical/environments.md, The migration rule).';

/**
 * The role Supabase's own services sign in with. The record skips it on an ordinary connection
 * (GUARD_SQL), but not on a replication connection, over which Realtime creates its publication
 * `supabase_realtime_messages_publication` when its first client connects. No worktree changed the
 * schema then, so such a row is no finding.
 */
const PLATFORM_ROLE = 'supabase_admin';

const GUARD_FUNCTION = 'werkflow_main_only';
const GUARD_TRIGGERS = ['werkflow_main_only', 'werkflow_main_only_truncate'] as const;
const DDL_FUNCTION = 'werkflow_record_ddl';
/** The record's event triggers: one for created and altered objects, one for dropped ones. */
const DDL_TRIGGERS = [
  ['werkflow_record_ddl', 'ddl_command_end'],
  ['werkflow_record_drop', 'sql_drop'],
] as const;
/** An object bound to a temporary table, such as a policy, names it in its identity. */
const ON_TEMPORARY = "'% on pg_temp.%'";

/** The record function's body. The guard query compares the installed one, so a changed body reinstalls. */
const RECORD_BODY = `
begin
  if current_setting('werkflow.stack_sync', true) = 'main' then
    return;
  end if;
  if tg_event = 'sql_drop' then
    insert into ${STACK_DDL_TABLE} (command_tag, object_type, object_identity, application_name, session_role)
    select tg_tag, dropped.object_type, dropped.object_identity, current_setting('application_name'), session_user
    from pg_event_trigger_dropped_objects() dropped
    where dropped.original and not dropped.is_temporary
      and coalesce(dropped.object_identity, '') not like ${ON_TEMPORARY};
  else
    insert into ${STACK_DDL_TABLE} (command_tag, object_type, object_identity, application_name, session_role)
    select command.command_tag, command.object_type, command.object_identity, current_setting('application_name'), session_user
    from pg_event_trigger_ddl_commands() command
    where command.schema_name is distinct from 'pg_temp' and command.command_tag not in ('GRANT', 'REVOKE')
      and coalesce(command.object_identity, '') not like ${ON_TEMPORARY};
  end if;
end
`;

/**
 * Installs the ledger trigger, again and again without harm. The Supabase CLI records a migration
 * in the same implicit transaction that ran its statements, so a refused ledger row rolls an
 * ordinary migration back: `supabase migration up`, `db push --local` and `migration repair
 * --local` fail before they change the stack. A migration that commits before its ledger row (its
 * own `commit;`, `create index concurrently`, `-- pg-delta: transaction=false`) keeps what it ran;
 * the hook refuses that route, and the event trigger below records what passes it.
 * The CLI prints the message and drops the hint, so the message carries the sanctioned commands.
 *
 * The event triggers record each schema change a session other than the sync commits, a drop
 * included: a function body pasted into psql, a migration statement committed before its ledger
 * row. Postgres names no object for a GRANT or REVOKE, so the record cannot tell a temporary
 * table's grant from a permanent one and leaves both out. A row belongs to the statement's
 * transaction, so a test that rolls its objects back records nothing, and temporary objects and
 * those bound to a temporary table, which end with their session, are left out. Supabase's
 * supautils skips an event trigger that `postgres` owns for its reserved roles, so the platform's own services (Realtime's daily
 * partitions, Auth and Storage migrations) and PostgREST's request roles record nothing either.
 * `enable always` keeps it firing under `session_replication_role = replica`.
 */
export const GUARD_SQL = `
begin;
create or replace function supabase_migrations.${GUARD_FUNCTION}() returns trigger
language plpgsql as $guard$
begin
  if current_setting('werkflow.stack_sync', true) = 'main' then
    return coalesce(new, old);
  end if;
  raise exception '${REFUSAL.replaceAll("'", "''")}';
end
$guard$;
create or replace trigger ${GUARD_TRIGGERS[0]} before insert or update or delete on supabase_migrations.schema_migrations
  for each row execute function supabase_migrations.${GUARD_FUNCTION}();
create or replace trigger ${GUARD_TRIGGERS[1]} before truncate on supabase_migrations.schema_migrations
  for each statement execute function supabase_migrations.${GUARD_FUNCTION}();
create table if not exists ${STACK_DDL_TABLE} (
  id bigint generated always as identity primary key,
  command_tag text not null,
  object_type text,
  object_identity text,
  application_name text not null,
  session_role text not null,
  recorded_at timestamptz not null default clock_timestamp()
);
create or replace function supabase_migrations.${DDL_FUNCTION}() returns event_trigger
language plpgsql security definer set search_path = '' as $record$${RECORD_BODY}$record$;
${DDL_TRIGGERS.map(
  ([name, event]) => `drop event trigger if exists ${name};
create event trigger ${name} on ${event} execute function supabase_migrations.${DDL_FUNCTION}();
alter event trigger ${name} enable always;`,
).join('\n')}
commit;
`;

/**
 * Answers `t` when both ledger triggers and both DDL record triggers exist and fire, and the record
 * function holds this body, in a read-only session.
 */
export const GUARD_QUERY = `select (select count(*) from pg_trigger where tgrelid = 'supabase_migrations.schema_migrations'::regclass and tgname in (${GUARD_TRIGGERS.map((name) => `'${name}'`).join(', ')}) and tgenabled = 'O') = ${GUARD_TRIGGERS.length} and (select count(*) from pg_event_trigger where evtname in (${DDL_TRIGGERS.map(([name]) => `'${name}'`).join(', ')}) and evtenabled = 'A') = ${DDL_TRIGGERS.length} and exists (select 1 from pg_proc where oid = to_regprocedure('supabase_migrations.${DDL_FUNCTION}()') and md5(prosrc) = '${createHash('md5').update(RECORD_BODY).digest('hex')}')`;

const inLedgerSchema = (title: string) => `${title}; Schema: supabase_migrations`;
const DDL_TABLE = STACK_DDL_TABLE.replace('supabase_migrations.', '');

/** Every object GUARD_SQL installs, by the title pg_dump gives its entry. */
const GUARD_DUMP_ENTRIES: ReadonlySet<string> = new Set([
  ...[GUARD_FUNCTION, DDL_FUNCTION].flatMap((name) => [
    inLedgerSchema(`${name}(); Type: FUNCTION`),
    inLedgerSchema(`FUNCTION ${name}(); Type: ACL`),
  ]),
  ...GUARD_TRIGGERS.map((name) => inLedgerSchema(`schema_migrations ${name}; Type: TRIGGER`)),
  ...DDL_TRIGGERS.map(([name]) => `${name}; Type: EVENT TRIGGER; Schema: -`),
  inLedgerSchema(`${DDL_TABLE}; Type: TABLE`),
  inLedgerSchema(`${DDL_TABLE}_id_seq; Type: SEQUENCE`),
  inLedgerSchema(`${DDL_TABLE} ${DDL_TABLE}_pkey; Type: CONSTRAINT`),
]);

/**
 * A plain pg_dump of the stack's schema without the guard, which no migration creates and no
 * customer database has. Loaded elsewhere, its record fails on the event triggers' owner and its
 * ledger trigger refuses the migration history. Every other entry stays, so a fault in the
 * product's schema still fails the load.
 */
export function withoutStackGuard(dump: string): string {
  return dump
    .split(/^(?=--\n-- (?:Name: |PostgreSQL database dump complete$))/m)
    .filter((entry) => {
      const title = /^--\n-- Name: (.+); Owner: /.exec(entry)?.[1];
      return title === undefined || !GUARD_DUMP_ENTRIES.has(title);
    })
    .join('');
}

/** Where the reset's steps live. */
const RESET_DOC = 'the supabase-live-workflow skill, "Reset the shared stack"';

export type SyncDecision =
  /** The stack holds a migration main lacks, one whose statements differ or one it cannot prove: only a reset repairs it. */
  | { kind: 'ahead'; lines: string[] }
  /** The stack answered, but its ledger could not be read: nothing proves it is main. */
  | { kind: 'unreadable'; lines: string[] }
  /** Main has merged migrations the stack lacks, by name. */
  | { kind: 'behind'; pending: readonly string[] }
  | { kind: 'current' };

const named = (names: readonly string[]) =>
  `${names.slice(0, 5).join(', ')}${names.length > 5 ? `, and ${names.length - 5} more` : ''}`;

/** What closes every refusal: only the reset brings a stack that is no longer main back to main. */
const RESET_LINES = [
  'Every SQL and browser plan on this machine drifts until the stack is reset to main. Tell your lead:',
  `the reset is announced first and runs when no worktree holds the stack (${RESET_DOC}).`,
];

/**
 * The lines naming each schema change a session committed outside the sync, none without one. A
 * sync cannot restore them: the ledger still reads as main, so it has nothing to apply.
 */
function schemaChangeLines(recorded: readonly StackDdl[]): string[] {
  const ddl = recorded.filter((change) => change.sessionRole !== PLATFORM_ROLE);
  if (!ddl.length) return [];
  return [
    `The shared local stack holds ${ddl.length} schema changes committed outside bun run stack:sync, so it is no longer main's:`,
    ...ddl
      .slice(0, 5)
      .map(
        (change) =>
          `  ${change.commandTag} ${change.objectIdentity ?? change.objectType ?? ''} by ${change.sessionRole} (${change.applicationName || 'no application_name'}) at ${change.recordedAt}`,
      ),
    ...(ddl.length > 5 ? [`  and ${ddl.length - 5} more in ${STACK_DDL_TABLE}`] : []),
    "A sync cannot restore them, because the migration ledger still reads as main. The reset rebuilds main's definitions",
    `and clears this record: bun run stack:reset -- ${RESET_CONFIRMATION}`,
  ];
}

/**
 * What the sync does about the drift between the stack's ledger and main's migrations, and about the
 * schema changes recorded outside the sync; `undefined` is a read that failed on a stack that
 * answered (a timeout, no ledger table, rows of an unknown shape), which never passes as main.
 */
export function syncDecision(
  drift: MigrationDrift | undefined,
  ddl: readonly StackDdl[] | undefined,
): SyncDecision {
  if (!drift)
    return {
      kind: 'unreadable',
      lines: [
        "The shared local stack answers, but its migration ledger could not be read, so nothing proves it is main's.",
        `Check that supabase_migrations.schema_migrations exists and answers; a stack without its ledger needs the reset (${RESET_DOC}).`,
      ],
    };
  if (!ddl)
    return {
      kind: 'unreadable',
      lines: [
        "The shared local stack answers, but its record of schema changes outside the sync could not be read, so nothing proves it is main's.",
        `Check that ${STACK_DDL_TABLE} answers; bun run stack:sync installs it on a stack without it.`,
      ],
    };
  const { stackOnly, changed, treeOnly, unverified, unknownVersions } = drift;
  const ledger =
    stackOnly.length || changed.length || unverified.length || unknownVersions.length
      ? [
          'The shared local stack holds migrations main lacks, so it is no longer main at some commit:',
          ...(stackOnly.length ? [`  ${stackOnly.length} not on main: ${named(stackOnly)}`] : []),
          ...(changed.length
            ? [`  ${changed.length} applied with other statements than main's: ${named(changed)}`]
            : []),
          ...(unverified.length
            ? [`  ${unverified.length} recorded without their statements, so unproven: ${named(unverified)}`]
            : []),
          ...(unknownVersions.length
            ? [
                `  ${unknownVersions.length} recorded under versions main has no file for, which the CLI refuses on its next migration up: ${named(unknownVersions)}`,
              ]
            : []),
        ]
      : [];
  const altered = [...ledger, ...schemaChangeLines(ddl)];
  if (altered.length) return { kind: 'ahead', lines: [...altered, ...RESET_LINES] };
  return treeOnly.length ? { kind: 'behind', pending: treeOnly } : { kind: 'current' };
}

/**
 * Why a local plan that reads the shared stack must not run, or undefined: no group reads it, the
 * run is CI or the Boat machine, whose stack is fresh, or nothing changed the stack outside the
 * sync. A record that cannot be read refuses too, since nothing proves the stack is main's.
 */
export function localSchemaChangeRefusal(
  groupIds: readonly string[],
  env: Readonly<Record<string, string | undefined>> = process.env,
  read: () => StackDdl[] | undefined = readStackDdl,
): string | undefined {
  if (env.CI === 'true' || env.WERKFLOW_BOAT_MACHINE === '1' || !readsSharedStack(groupIds)) return undefined;
  const ddl = read();
  if (!ddl)
    return `The record of schema changes on the shared stack (${STACK_DDL_TABLE}) could not be read, so nothing proves the stack is main's. Start the stack (bunx supabase start), then run bun run stack:sync.`;
  const lines = schemaChangeLines(ddl);
  return lines.length ? [...lines, ...RESET_LINES].join('\n') : undefined;
}

/**
 * The sync's `migration up`. Main's migrations land in merge order, but their versions are
 * authoring timestamps, so a merged migration often carries a version older than the ledger's
 * newest. As on staging and production, that requires `--include-all`
 * (werk-flow/werkflow-planning#427). The sync passes it every time: it runs only after
 * `syncDecision` found nothing on the stack that main lacks, so the flag applies main's merged
 * migrations and nothing else, and plain `migration up` would refuse only that routine case.
 */
export const MIGRATION_UP = ['migration', 'up', '--include-all'] as const;

/** What a failed `migration up` prints: each case the CLI's output shows, with its recovery. */
export function migrationUpFailure(pending: readonly string[]): string[] {
  return [
    `[stack] Applying main's ${pending.length} pending migrations failed (${named(pending)}); the CLI's output is above.`,
    '  "Remote migration versions not found in local migrations directory": the ledger holds a version main has no file for,',
    `  a branch's migration on the shared stack. Only the reset repairs it: tell your lead; it is announced first and runs when no worktree holds the stack (${RESET_DOC}).`,
    "  An error in a migration's statements: main's migrations passed CI on a fresh database, so this stack holds data or",
    `  objects main's migrations never made. Tell your lead with the output; the reset rebuilds the stack from main (${RESET_DOC}).`,
    '  No connection: the stack stopped. Run bunx supabase start, then bun run stack:sync.',
  ];
}

/** The lines a refused reset prints: who holds the stack, and that a reset reaches each of them. */
export function resetRefusal(
  holders: readonly { operation: string; workspace: string; mode: string; startedAt: string }[],
): string[] {
  return [
    `Refused: ${holders.length} runs hold the shared local stack, and a reset deletes the test world each of them uses:`,
    ...holders.map(
      (holder) =>
        `  "${holder.operation}" (${holder.mode}, ${holder.workspace}, started ${holder.startedAt})`,
    ),
    'Run the reset when they have ended.',
  ];
}

/** What the confirmation flag stands for, printed when it is missing. */
export const RESET_CONFIRMATION = '--destroy-test-data';
export const RESET_WARNING = [
  `Refused: a reset needs ${RESET_CONFIRMATION}, because it deletes what every worktree on this machine keeps in the stack:`,
  "  each worktree's retained test worlds and the lab world, every storage object, auth user and captured mail.",
  `Announce it first and run it when no worktree holds the stack (${RESET_DOC}):`,
  `  bun run stack:reset -- ${RESET_CONFIRMATION}`,
];
