import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type OpenMigration, migrationOrderProblems } from './migration-order';
import { temporaryDirectory } from '../temporary-directory';

function git(root: string, ...args: string[]): void {
  execFileSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd: root, stdio: 'ignore' },
  );
}

function addMigration(root: string, name: string, sql: string, commit: boolean): void {
  writeFileSync(join(root, 'supabase/migrations', name), sql);
  if (!commit) return;
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '--no-verify', '-m', name);
}

/**
 * A feature branch cut from main before main merged two newer migrations: one on jobs, one that
 * replaces the function close_period.
 */
function repository(): string {
  const root = temporaryDirectory('werkflow-migration-order-');
  git(root, 'init', '--quiet', '--initial-branch=main');
  mkdirSync(join(root, 'supabase/migrations'), { recursive: true });
  addMigration(root, '20261020100000_first.sql', 'create table jobs (id int);\n', true);
  git(root, 'branch', 'feature');
  addMigration(root, '20261025100000_job_note.sql', 'alter table jobs add column note text;\n', true);
  addMigration(
    root,
    '20261026100000_close_period.sql',
    'create or replace function close_period() returns void language sql as $$ select 1 $$;\n',
    true,
  );
  git(root, 'checkout', '--quiet', 'feature');
  return root;
}

const problems = (root: string, openPullRequests: readonly OpenMigration[] | null = []): string[] =>
  migrationOrderProblems({ repositoryRoot: root, mainRef: 'main', openPullRequests });

test('a migration older than main newest that changes other objects passes without a rename', () => {
  const root = repository();
  addMigration(root, '20261022120000_add_visits.sql', 'create table visits (id int);\n', true);
  expect(problems(root)).toEqual([]);
});

test('a migration older than a main migration that changes the same object fails, names both, and the rename clears the newest conflict', () => {
  const root = repository();
  addMigration(root, '20261022120000_job_due.sql', 'alter table public.jobs add column due date;\n', false);
  expect(problems(root)).toEqual([
    'supabase/migrations/20261022120000_job_due.sql changes what a migration with a higher version on main also changes: 20261025100000_job_note.sql (public.jobs). Staging and production can apply these in the opposite order from a fresh database, producing different schemas. Rename it to supabase/migrations/20261025100001_job_due.sql (docs/technical/environments.md, "The migration rule").',
  ]);
});

test('a migration that main has is never edited, renamed or deleted, committed or not', () => {
  const root = repository();
  const FIRST = 'supabase/migrations/20261020100000_first.sql';
  const text = 'create table jobs (id int);\n';
  const refused = [
    expect.stringMatching(/^supabase\/migrations\/20261020100000_first\.sql is not the file main has/),
  ];
  addMigration(root, '20261020100000_first.sql', `${text}create table visits (id int);\n`, false);
  expect(problems(root)).toEqual(refused);
  git(root, 'commit', '--quiet', '--no-verify', '-a', '-m', 'Edits it');
  expect(problems(root)).toEqual(refused);
  // A comment changes nothing on a database, but the file is still no longer the one that ran.
  addMigration(root, '20261020100000_first.sql', `-- why\n${text}`, true);
  expect(problems(root)).toEqual(refused);
  addMigration(root, '20261020100000_first.sql', text, true);
  expect(problems(root)).toEqual([]);
  git(root, 'mv', FIRST, FIRST.replace('first', 'second'));
  expect(problems(root)).toEqual(expect.arrayContaining(refused));
  git(root, 'reset', '--quiet', '--hard');
  // Another file keeps the folder, which git drops when it is empty.
  addMigration(root, '20261101100000_other.sql', 'create table visits (id int);\n', true);
  git(root, 'rm', '--quiet', FIRST);
  expect(problems(root)).toEqual(refused);
});

test('a branch behind main that holds another text of a newer main migration fails', () => {
  const root = repository();
  addMigration(root, '20261025100000_job_note.sql', 'alter table jobs add column note varchar;\n', true);
  expect(problems(root)).toEqual([
    expect.stringMatching(/^supabase\/migrations\/20261025100000_job_note\.sql is not the file main has/),
  ]);
});

test('an opaque statement conflicts with every newer main migration', () => {
  const root = repository();
  addMigration(root, '20261025120000_backfill.sql', 'do $$ begin perform 1; end $$;\n', false);
  expect(problems(root)).toEqual([
    expect.stringContaining(
      '20261026100000_close_period.sql (a statement it cannot read ("do $$ begin perform 1; end $$")). Staging and production',
    ),
  ]);
  expect(problems(root)[0]).toContain('Rename it to supabase/migrations/20261026100001_backfill.sql');
});

test('a version main already holds fails, and the rename skips every taken version', () => {
  const root = repository();
  addMigration(root, '20261025100000_same_version.sql', 'create table visits (id int);\n', false);
  expect(problems(root, [{ pullRequest: 7, name: '20261025100001_other.sql' }])).toEqual([
    'supabase/migrations/20261025100000_same_version.sql has the version of 20261025100000_job_note.sql on main; the ledger keeps one row per version. Rename it to supabase/migrations/20261025100002_same_version.sql (docs/technical/environments.md, "The migration rule").',
  ]);
});

test('a version another open pull request holds fails; the same file in an open pull request is this one', () => {
  const root = repository();
  addMigration(root, '20261027100000_visits.sql', 'create table visits (id int);\n', true);
  expect(
    problems(root, [
      { pullRequest: 12, name: '20261027100000_visits.sql' },
      { pullRequest: 13, name: '20261027100000_offers.sql' },
    ]),
  ).toEqual([expect.stringContaining('has the version of 20261027100000_offers.sql in #13;')]);
  expect(problems(root, [{ pullRequest: 12, name: '20261027100000_visits.sql' }])).toEqual([]);
  // GitHub unreadable: main's own history still decides.
  expect(problems(root, null)).toEqual([]);
});

test('a branch migration that main already holds, as after a squash merge, passes', () => {
  const root = repository();
  addMigration(root, '20261022120000_merged.sql', 'alter table jobs add column due date;\n', true);
  git(root, 'checkout', '--quiet', 'main');
  addMigration(root, '20261022120000_merged.sql', 'alter table jobs add column due date;\n', true);
  addMigration(root, '20261028100000_later.sql', 'alter table jobs add column later int;\n', true);
  git(root, 'checkout', '--quiet', 'feature');
  expect(problems(root)).toEqual([]);
});

test('a queue entry is checked against the entry ahead of it: a lower version after a higher one on the same object fails', () => {
  const root = repository();
  git(root, 'checkout', '--quiet', 'main');
  // Two queued PRs squashed in landing order: the first adds the higher version, the second a lower
  // one that changes the same table. Neither is on main before the batch.
  addMigration(root, '20261027100000_job_due.sql', 'alter table public.jobs add column due date;\n', true);
  const first = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  addMigration(
    root,
    '20261026120000_job_owner.sql',
    'alter table public.jobs add column owner text;\n',
    true,
  );
  expect(migrationOrderProblems({ repositoryRoot: root, mainRef: first, openPullRequests: [] })).toEqual([
    expect.stringContaining(
      `supabase/migrations/20261026120000_job_owner.sql changes what a migration with a higher version on ${first} also changes: 20261027100000_job_due.sql (public.jobs).`,
    ),
  ]);
  const base = execFileSync('git', ['rev-parse', 'main~2'], { cwd: root, encoding: 'utf8' }).trim();
  // Against main before both, neither migration conflicts with anything there.
  expect(migrationOrderProblems({ repositoryRoot: root, mainRef: base, openPullRequests: [] })).toEqual([]);
});

// Rule test: compatibility enforcement uses added file names, never a timestamp cutoff.
test('new files are checked even at older versions; applied history is left unchanged', () => {
  const root = repository();
  git(root, 'checkout', '--quiet', 'main');
  addMigration(root, '20261027100000_history.sql', 'drop table public.retired;', true);
  expect(problems(root)).toEqual([]);
  addMigration(
    root,
    '20000101000000_foreign_key.sql',
    'alter table public.legacy add foreign key (job_id) references public.jobs(id);',
    false,
  );
  expect(problems(root)).toEqual([
    expect.stringContaining(
      'supabase/migrations/20000101000000_foreign_key.sql:1: alter table public.legacy add foreign key (job_id) references public.jobs(id). Expand only:',
    ),
    expect.stringContaining('Add CHECK and foreign-key constraints on existing tables NOT VALID'),
  ]);
});

test('the gate compares new function declarations with the base catalog', () => {
  const root = repository();
  git(root, 'checkout', '--quiet', 'main');
  addMigration(
    root,
    '20261027100000_save_job.sql',
    'create function public.save_job(p_id uuid) returns void language sql as $$ select 1 $$;',
    true,
  );
  git(root, 'checkout', '--quiet', '-b', 'contract');
  addMigration(
    root,
    '20261028100000_changed.sql',
    'create or replace function public.save_job(p_job_id uuid) returns void language sql as $$ select 2 $$;',
    true,
  );
  expect(problems(root)).toEqual([
    expect.stringContaining('Keep the previous function signature and parameter names'),
  ]);
});
