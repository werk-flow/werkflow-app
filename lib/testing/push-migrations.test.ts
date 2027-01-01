// The push behind staging.yml and release.yml: a migration that cannot get its lock gives it back
// and is tried again, every other failure stops at once, and no part of the address is printed.
// check:changed scans .github/workflows/{staging,release}.yml
import { beforeEach, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

import { CI_TOOLS } from './ci/dag';
import { readWorkflow } from './ci-workflow';
import { temporaryDirectory } from './temporary-directory';

const scripts = resolve(import.meta.dir, '../../.github/scripts');
const PARTS = [
  'db.example.test',
  'postgres.projectref',
  'projectref',
  'p@ss/word',
  'p%40ss%2Fword',
  'ledger',
];
const DATABASE_URL =
  'postgresql://postgres.projectref:p%40ss%2Fword@db.example.test:6543/ledger?sslmode=require&connect_timeout=7';
const LINE = "set local lock_timeout = '5s';\n";
const APPLYING = 'Applying migration 20270101000001_table.sql...\n';
const LOCKED = 'ERROR: canceling statement due to lock timeout (SQLSTATE 55P03)\nAt statement: 1\n';
const FILES = {
  '20270101000001_table.sql':
    "create function f() returns void language plpgsql as $$\nbegin\n  null;\nend;\n$$; -- begin; 'x\n" +
    'create function g() returns int begin atomic select 1; end;\n',
  '20270101000002_build index.sql': 'create table a(id int);\ncreate index concurrently i on a(id);\n',
  '20270101000003_own.sql': '-- why\nbegin;\nselect 1;\ncommit;\n',
  '20270101000004_marked.sql': '-- pg-delta: transaction=false\nselect 1;\n',
  '20270101000005_nested.sql':
    "select 1 /* a /* b */ don't */;\ncreate index concurrently i on a(id);\ncomment on index i is 'x';\n",
  '20270101000006_end.sql': 'create table b(id int); end; alter table a add column c int;\n',
  '20270101000007_escape.sql': "select e'a'\n'b\\'c';\nvacuum a;\nselect 'd';\n",
  '20270101000008_comment.sql': "select e'a' -- it's\n;\nvacuum a;\nselect 'd';\n",
  '20270101000009_tag.sql': "do $do$ begin raise notice '$DO$'; end $do$;\ncommit;\nselect '$DO$';\n",
};

// Answers try n with $STUB/answer-n and exit code $STUB/exit-n, else with success. It keeps its
// arguments, connection variables and the migrations it was given.
const CLI = `#!/usr/bin/env bash
n=$(($(cat "$STUB/tries" 2> /dev/null || echo 0) + 1))
echo "$n" > "$STUB/tries"
echo "$*" >> "$STUB/arguments"
env | grep -E '^(PG|DATABASE_URL)' | sort > "$STUB/environment"
rm -rf "$STUB/given"
cp -R "\${@: -1}/supabase" "$STUB/given"
echo "\${@: -1}" > "$STUB/folder"
cat "$STUB/answer-$n" 2> /dev/null
exit "$(cat "$STUB/exit-$n" 2> /dev/null || echo 0)"
`;

let stub = '';
let checkout = '';

beforeEach(() => {
  stub = temporaryDirectory('push-stub-');
  checkout = temporaryDirectory('push-checkout-');
  for (const [name, text] of [
    ['supabase', CLI],
    ['sleep', '#!/usr/bin/env bash\necho "$1" >> "$STUB/pauses"\n'],
  ] as const) {
    writeFileSync(join(stub, name), text);
    chmodSync(join(stub, name), 0o755);
  }
  mkdirSync(join(checkout, 'supabase/migrations'), { recursive: true });
  writeFileSync(join(checkout, 'supabase/config.toml'), 'project_id = "test"\n');
  for (const [name, sql] of Object.entries(FILES))
    writeFileSync(join(checkout, 'supabase/migrations', name), sql);
});

const kept = (name: string) => (existsSync(join(stub, name)) ? readFileSync(join(stub, name), 'utf8') : '');

function answer(tries: number, text: string, exit: number) {
  writeFileSync(join(stub, `answer-${tries}`), text);
  writeFileSync(join(stub, `exit-${tries}`), String(exit));
}

/** Runs the script against the stubs. No run may print a part of the address. */
function push(url = DATABASE_URL) {
  const run = spawnSync('python3', [join(scripts, 'push-migrations.py')], {
    cwd: checkout,
    encoding: 'utf8',
    env: { NODE_ENV: 'test', PATH: `${stub}:${process.env.PATH}`, STUB: stub, DATABASE_URL: url },
  });
  const output = run.stdout + run.stderr;
  for (const part of PARTS) {
    expect(output).not.toContain(part);
    expect(kept('arguments')).not.toContain(part);
  }
  return { status: run.status, output, tries: Number(kept('tries')), pauses: kept('pauses').split('\n') };
}

test('a lock timeout is tried again, on copies that set the timeout in their own transaction', () => {
  answer(1, APPLYING + LOCKED, 1);
  const run = push();
  expect(run, run.output).toMatchObject({ status: 0, tries: 2, pauses: ['5', ''] });
  expect(kept('environment').trim().split('\n')).toEqual([
    'PGCONNECT_TIMEOUT=7',
    'PGDATABASE=ledger',
    'PGHOST=db.example.test',
    'PGPASSWORD=p@ss/word',
    'PGPORT=6543',
    'PGSSLMODE=require',
    'PGUSER=postgres.projectref',
  ]);
  const protectedFile = '20270101000001_table.sql';
  expect(kept(`given/migrations/${protectedFile}`)).toBe(LINE + FILES[protectedFile]);
  expect(readdirSync(join(stub, 'given/migrations')).sort()).toEqual(Object.keys(FILES));
  expect(kept('given/config.toml')).not.toBe('');
  expect(existsSync(kept('folder').trim())).toBe(false);
  for (const [name, sql] of Object.entries(FILES))
    expect(readFileSync(join(checkout, 'supabase/migrations', name), 'utf8')).toBe(sql);
});

test('a lock that never comes ends after the fifth try with the exit code of the CLI', () => {
  for (const tries of [1, 2, 3, 4, 5]) answer(tries, APPLYING + LOCKED, 3);
  const run = push();
  expect(run, run.output).toMatchObject({ status: 3, tries: 5, pauses: ['5', '10', '20', '40', ''] });
  expect(run.output).toContain('::error::A migration did not get its lock in 5 tries.');
});

test.each([
  ['another error', `${APPLYING}ERROR: relation "a" already exists (SQLSTATE 42P07)\nAt statement: 1\n`],
  ['a deadlock', `${APPLYING}ERROR: deadlock detected (SQLSTATE 40P01)\n`],
  [
    'an error whose statement quotes a lock timeout',
    `${APPLYING}ERROR: syntax error (SQLSTATE 42601)\n${LOCKED}`,
  ],
  [
    'an error of several lines that quotes a migration and a lock timeout',
    `Applying migration 20270101000002_build index.sql...\nERROR: invalid input: "\n${APPLYING}${LOCKED}" (SQLSTATE 22P02)\n`,
  ],
  ['output without a code', `${APPLYING}canceling statement due to lock timeout\n`],
  ['a lock timeout of an unnamed file', LOCKED],
  [
    'a lock timeout of a file pushed unchanged',
    `${APPLYING}Applying migration 20270101000002_build index.sql...\n${LOCKED}${APPLYING}`,
  ],
  [
    'a failed connection',
    'failed to connect to postgres: failed to connect to `host=db.example.test user=postgres.projectref database=ledger`: dial error (connect ECONNREFUSED 192.0.2.7:6543) p@ss/word p%40ss%2Fword\n',
  ],
])('%s stops at once with the exit code of the CLI', (_, text) => {
  answer(1, text, 7);
  const run = push();
  expect(run, run.output).toMatchObject({ status: 7, tries: 1, pauses: [''] });
  expect(run.output).not.toContain('192.0.2.7');
});

test('a file the CLI does not run in one transaction is pushed unchanged, and the log names it', () => {
  const names = Object.keys(FILES);
  answer(1, names.map((name) => `Applying migration ${name}...\n`).join(''), 0);
  const { output } = push();
  for (const [name, sql] of Object.entries(FILES).slice(1)) {
    expect(kept(`given/migrations/${name}`)).toBe(sql);
    expect(output).toContain(`${name} runs without a lock timeout`);
  }
  expect(output).not.toContain(`${names[0]} runs without`);
});

test('the log names the file, statement and code of an error, and nothing the database quotes', () => {
  const quoted =
    'Key (email)=(person@example.test) is duplicated.\nApplying migration person@example.test.sql...';
  const error = `ERROR: person@example.test is taken (SQLSTATE 23505)\n${quoted}\nAt statement: 2\ncreate\n`;
  answer(1, APPLYING + error, 1);
  const { output } = push();
  expect(output).toContain('20270101000001_table.sql failed: SQLSTATE 23505, statement 2.');
  expect(output).not.toContain('person@example.test');
});

test('a migration that cannot be copied stops the run before any push', () => {
  symlinkSync('missing.sql', join(checkout, 'supabase/migrations/20270101000010_gone.sql'));
  const run = push();
  expect(run, run.output).toMatchObject({ status: 1, tries: 0 });
});

test.each([
  ['an unknown option', `${DATABASE_URL}&options=projectref`],
  ['a repeated option', `${DATABASE_URL}&sslmode=disable`],
  ['two hosts', DATABASE_URL.replace('@', '@other.example.test,')],
])('an address with %s stops before any migration', (_, url) => {
  const run = push(url);
  expect(run).toMatchObject({ status: 1, tries: 0 });
  expect(run.output).toContain('No migration ran.');
});

test('the Supabase CLI is the version the push was rehearsed with', () => {
  const release = readFileSync(join(scripts, '../workflows/release.yml'), 'utf8');
  const versions = [...release.matchAll(/supabase\/setup-cli@.*\n\s+with:\n\s+version: (.+)/g)].map(
    ([, version]) => version,
  );
  expect(
    [CI_TOOLS.supabaseCli, ...versions],
    'The push reads the output of this CLI version. With the new one on a throwaway database, rehearse again: ' +
      'notices and warnings between two files print nothing, and a lock timeout is retried. Then raise the number here.',
  ).toEqual(['2.122.1', '2.122.1']);
});

test('staging and the release run the same push, and an older release commit gets it from the workflow', () => {
  const release = readWorkflow('release.yml');
  const name = 'Apply pending migrations to PROD';
  expect(release.step('release', name).run).toBe(
    readWorkflow('staging.yml').step('migrate', 'Apply pending migrations').run,
  );
  const git = (...args: string[]) => {
    const run = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], {
      cwd: checkout,
      encoding: 'utf8',
    });
    expect(run.status, run.stderr).toBe(0);
    return run.stdout.trim();
  };
  git('init', '-qb', 'main');
  mkdirSync(join(checkout, '.github/scripts'), { recursive: true });
  writeFileSync(join(checkout, '.github/scripts/older.sh'), '');
  git('add', '.');
  git('commit', '-qm', 'older');
  cpSync(join(scripts, 'push-migrations.py'), join(checkout, '.github/scripts/push-migrations.py'));
  git('add', '.');
  git('commit', '-qm', 'workflow');
  const GITHUB_SHA = git('rev-parse', 'HEAD');
  git('checkout', '-q', 'HEAD~1');
  const env = { PATH: `${stub}:${process.env.PATH}`, STUB: stub, DATABASE_URL, GITHUB_SHA };
  const restored = release.runStep('release', "Use the release workflow's scripts", { cwd: checkout, env });
  expect(restored.passed, restored.output).toBe(true);
  const pushed = release.runStep('release', name, { cwd: checkout, env });
  expect(pushed.passed, pushed.output).toBe(true);
  expect(kept('tries').trim()).toBe('1');
});
