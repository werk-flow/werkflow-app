// check:changed scans supabase/migrations/*.sql
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  unmarkedDestructiveStatements,
  validatedConstraintsOnExistingTables,
} from '../testing/local-stack/migration-compatibility';
import { repositoryRoot } from '../conventions/product-sources';

// Tier 2 for the expand-only rule of the migration rule
// (docs/technical/environments.md#the-migration-rule). A top-level statement
// that the previous release's code may not survive carries a marker in the
// comment lines directly above it: a drop, a truncate, a delete, a dropped
// column or constraint, a rename, a column type change, a new NOT NULL column
// without a default, a new NOT NULL, CHECK, UNIQUE or foreign-key rule on an
// existing table, a changed or revoked access rule. Statements inside a
// function body are the function's logic, not migration steps, and are not
// checked. A changed return shape of a function that existing code calls is
// not visible to this probe and stays a review point.
//
// Applied migrations are immutable, so committed files cannot gain a marker.
// The rule applies to every migration whose version is greater than
// MARKER_REQUIRED_AFTER, the last migration committed before the rule landed;
// from RELEASE_MARKER_AFTER on, the marker names the release whose code no
// longer needs what the statement removes: `-- @destructive: after release
// <production commit>: <reason>`. Never raise these constants: a new file is
// always checked.
const MARKER_REQUIRED_AFTER = '20261006100100';
const RELEASE_MARKER_AFTER = '20261022110000';

describe('destructive migration statements', () => {
  test('every destructive statement in a new migration carries a reasoned @destructive marker', () => {
    const directory = join(repositoryRoot, 'supabase/migrations');
    const offenders = readdirSync(directory)
      .filter((file) => file.endsWith('.sql') && file.slice(0, 14) > MARKER_REQUIRED_AFTER)
      .flatMap((file) =>
        unmarkedDestructiveStatements(
          readFileSync(join(directory, file), 'utf8'),
          file.slice(0, 14) > RELEASE_MARKER_AFTER,
        ).map((statement) => `supabase/migrations/${file}:${statement}`),
      );
    expect(
      offenders,
      'Expand only: add the replacement first and contract in a later release, then mark the statement `-- @destructive: after release <production commit>: <why that build no longer needs it>` (migration rule)',
    ).toEqual([]);
  });

  test('the probe flags unmarked top-level statements and ignores marked ones and function bodies', () => {
    const planted = [
      'drop function public.old_helper(uuid);',
      '-- @destructive: replaced by new_helper, which the deployed build already calls',
      'drop function public.older_helper(uuid);',
      '-- @destructive: too short',
      'alter table public.jobs drop column legacy_note;',
      'alter table public.jobs alter column legacy_note drop not null;',
      'create function public.f() returns void language sql as $$ delete from public.jobs; drop table x; $$;',
      'create function public.g() returns void language plpgsql as $fn1$ begin drop table y; end $fn1$;',
      "comment on table public.jobs is 'drop table jobs; delete from jobs';",
      'delete from public.jobs where false;',
      'alter table public.jobs rename column title to name;',
      'alter table public.jobs alter column title type varchar(80);',
    ].join('\n');
    expect(unmarkedDestructiveStatements(planted)).toEqual([
      '1: drop function public.old_helper(uuid)',
      '5: alter table public.jobs drop column legacy_note',
      '10: delete from public.jobs where false',
      '11: alter table public.jobs rename column title to name',
      '12: alter table public.jobs alter column title type varchar(80)',
    ]);
  });

  test('the probe flags what older code may not survive, except on a table the migration creates', () => {
    const planted = [
      'create table public.fresh (id uuid primary key, name text);',
      "alter table public.fresh add constraint fresh_name_check check (name <> '');",
      'create unique index fresh_name_key on public.fresh (name);',
      "alter table public.jobs add constraint jobs_title_check check (title <> '');",
      'create unique index jobs_title_key on public.jobs (title);',
      'alter table public.jobs add column priority_rank integer not null;',
      'alter table public.jobs add column ranked boolean not null default false;',
      'alter table public.jobs alter column title set not null;',
      "alter type public.job_status rename value 'parked' to 'geparkt';",
      'revoke select on public.jobs from authenticated;',
      'alter policy jobs_read on public.jobs using (false);',
      'alter table public.fresh add column note text not null;',
      'revoke all on function public.fresh_helper(uuid) from public, anon;',
      'alter table public.jobs add column rank integer default 0 not null;',
      'alter table public.fresh alter column name set not null;',
      'alter table public.fresh enable row level security;',
      'alter table public.jobs enable row level security;',
      'create table if not exists public.jobs (id uuid primary key);',
      'create unique index jobs_id_key on public.jobs (id);',
      'alter table public.jobs add column amount numeric(10,2) not null;',
      'alter table public.jobs add column note text, add column total numeric(10,2) not null default 0;',
      'revoke all on table public.fresh from public, anon, authenticated, service_role;',
      'revoke all on table public.jobs from anon;',
    ].join('\n');
    expect(unmarkedDestructiveStatements(planted, true)).toEqual([
      "4: alter table public.jobs add constraint jobs_title_check check (title <> 'text' )",
      '5: create unique index jobs_title_key on public.jobs (title)',
      '6: alter table public.jobs add column priority_rank integer not null',
      '8: alter table public.jobs alter column title set not null',
      "9: alter type public.job_status rename value 'text' to 'text'",
      '10: revoke select on public.jobs from authenticated',
      '11: alter policy jobs_read on public.jobs using (false)',
      '17: alter table public.jobs enable row level security',
      '19: create unique index jobs_id_key on public.jobs (id)',
      '20: alter table public.jobs add column amount numeric(10,2) not null',
      '23: revoke all on table public.jobs from anon',
    ]);
  });

  test('from the release marker rule on, a marker names the release whose code no longer needs the object', () => {
    const named = [
      '-- @destructive: after release 52803322: production no longer calls the old helper',
      'drop function public.old_helper(uuid);',
      '-- @destructive: the deployed build no longer calls it',
      'drop function public.older_helper(uuid);',
    ].join('\n');
    expect(unmarkedDestructiveStatements(named, true)).toEqual([
      '4: drop function public.older_helper(uuid)',
    ]);
  });
});

// Tier 2: a CHECK added to an existing table is added NOT VALID. A validated
// ADD CONSTRAINT scans every row under an ACCESS EXCLUSIVE lock, and a row that
// DEV or PROD holds but the local stack does not fails the push after the
// merge. NOT VALID checks every new write as before; a later VALIDATE
// CONSTRAINT checks the old rows without blocking writes. The rule applies to
// every migration after NOT_VALID_REQUIRED_AFTER, the newest on main when it
// landed. Never raise it.
const NOT_VALID_REQUIRED_AFTER = '20261201180000';

/**
 * Statements that were in review when the rule landed and merged after it.
 * Applied migrations are immutable, so each is named by file and line with its
 * reason. Never exempt a statement that DEV has not applied yet: fix it instead.
 */
const NOT_VALID_EXEMPTIONS: ReadonlyMap<string, string> = new Map([
  [
    '20261202120000_preview_the_inventory_import_and_book_it_once.sql:46',
    'merged concurrently with the rule; each CHECK sits on a new column that is NULL or defaults to an allowed value, so existing rows pass',
  ],
]);

describe('checks on existing tables', () => {
  test('a new migration adds a CHECK to an existing table NOT VALID', () => {
    const directory = join(repositoryRoot, 'supabase/migrations');
    const flagged = readdirSync(directory)
      .filter((file) => file.endsWith('.sql') && file.slice(0, 14) > NOT_VALID_REQUIRED_AFTER)
      .flatMap((file) =>
        validatedConstraintsOnExistingTables(readFileSync(join(directory, file), 'utf8')).map(
          (statement) => ({
            key: `${file}:${statement.split(':')[0]}`,
            statement: `${file}:${statement}`,
          }),
        ),
      );
    const offenders = flagged
      .filter(({ key }) => !NOT_VALID_EXEMPTIONS.has(key))
      .map(({ statement }) => `supabase/migrations/${statement}`);
    expect(offenders, 'End each `add constraint … check (…)` on an existing table with `not valid`').toEqual(
      [],
    );
    const flaggedKeys = new Set(flagged.map(({ key }) => key));
    expect(
      [...NOT_VALID_EXEMPTIONS.keys()].filter((key) => !flaggedKeys.has(key)),
      'An exemption names a statement the probe no longer flags: remove it',
    ).toEqual([]);
  });

  // The flagged statements of two review findings, and their landed fixes.
  test('the probe flags a validated CHECK on an existing table only', () => {
    const flagged = [
      'alter table public.job_material_lines',
      '  add constraint job_material_lines_source_complete',
      '    check ((source_kind is null) = (source_id is null)),',
      '  add constraint job_material_lines_source_kind_format',
      "    check (source_kind ~ '^[a-z][a-z0-9_]{0,62}$');",
      'alter table public.attention_events',
      '  add constraint attention_events_source_type_check check (',
      "    source_type = any (array['time_session_approval', 'client_request_callback_overdue'])",
      '  );',
      'create table public.fresh (id uuid primary key, name text);',
      "alter table public.fresh add constraint fresh_name_check check (name <> '');",
      "alter table public.jobs add column note text, add constraint jobs_note_check check (note <> '') not valid;",
      'alter table public.jobs add column quantity integer default -1 check (quantity > 0);',
      'alter table public.jobs add constraint "positive quantity" check (quantity > 0) not valid;',
      'alter table public.jobs add constraint "the ""real"" note" check (note <> \'\') not valid;',
      "alter table public.jobs add constraint jobs_note_comma check (note not in (',', 'add column x int check (')) not valid;",
    ].join('\n');
    expect(validatedConstraintsOnExistingTables(flagged)).toEqual([
      '1: alter table public.job_material_lines add constraint job_material_lines_source_complete check ((sour',
      '6: alter table public.attention_events add constraint attention_events_source_type_check check ( source',
      '13: alter table public.jobs add column quantity integer default -1 check (quantity > 0)',
    ]);
    const fixed = flagged
      .replace("{0,62}$');", () => "{0,62}$') not valid;")
      .replace('(source_id is null)),', '(source_id is null)) not valid,')
      .replace(
        "'client_request_callback_overdue'])\n  );",
        "'client_request_callback_overdue'])\n  ) not valid;",
      );
    expect(validatedConstraintsOnExistingTables(fixed)).toEqual([
      '13: alter table public.jobs add column quantity integer default -1 check (quantity > 0)',
    ]);
  });
});
