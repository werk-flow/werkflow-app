// check:changed scans .github/scripts/credential-expiry.tsv
// Rule test: a health check hands its credential to curl and psql outside their arguments, which
// any local user of a shared runner reads in /proc/<pid>/cmdline. A GitHub or Vercel token also
// fails when the provider reports another expiry date than credential-expiry.tsv.
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const script = resolve(import.meta.dir, '../../.github/scripts/health-check.sh');

// Records each program's arguments, psql's PGPASSWORD, and the curl configs it read.
const STUBS = {
  psql: `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$STUB/arguments"
printf '%s' "$PGPASSWORD" > "$STUB/pgpassword"
`,
  curl: `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$STUB/arguments"
previous=
for argument in "$@"; do
  case "$previous" in
    --config) cat "$argument" >> "$STUB/config" ;;
    --output) printf '%s' "$ANSWER_BODY" > "$argument" ;;
    --dump-header) printf '%s' "$ANSWER_HEADERS" > "$argument" ;;
  esac
  previous="$argument"
done
printf 200
`,
};

let stub = '';

beforeEach(() => {
  stub = mkdtempSync(join(tmpdir(), 'health-check-'));
  for (const [name, body] of Object.entries(STUBS)) {
    writeFileSync(join(stub, name), body);
    chmodSync(join(stub, name), 0o755);
  }
});

afterEach(() => rmSync(stub, { recursive: true, force: true }));

function check(
  kind: string,
  value: string,
  argument = '',
  { variable = 'CREDENTIAL', body = '', headers = '' } = {},
) {
  const result = spawnSync('bash', [script, 'dev', 'proof', kind, variable, argument], {
    encoding: 'utf8',
    env: {
      NODE_ENV: 'test',
      PATH: `${stub}:${process.env.PATH ?? ''}`,
      STUB: stub,
      RUNNER_TEMP: stub,
      ANSWER_BODY: body,
      ANSWER_HEADERS: headers,
      [variable]: value,
    },
  });
  const read = (name: string) => (existsSync(join(stub, name)) ? readFileSync(join(stub, name), 'utf8') : '');
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
    arguments: read('arguments'),
    pgpassword: read('pgpassword'),
    config: read('config'),
  };
}

test('psql gets the URL without its password, and the decoded password through PGPASSWORD', () => {
  const result = check(
    'database',
    'postgresql://user.ref:p%40ss%5Cw%0A@db.example.test:5432/postgres?sslmode=require',
  );
  expect(result.status, result.output).toBe(0);
  expect(result.arguments).toStartWith(
    'postgresql://user.ref@db.example.test:5432/postgres?sslmode=require ',
  );
  expect(result.arguments).not.toContain('p%40ss');
  expect(result.pgpassword).toBe('p@ss\\w\n');
});

test('a connection string that could carry a credential elsewhere fails before psql runs', () => {
  for (const value of [
    'postgresql://user@db.example.test/postgres?password=secret',
    'postgresql://user@db.example.test/postgres?%70assword=secret',
    'postgresql://user@db.example.test/postgres?sslpassword=secret',
    'host=db.example.test user=user password=secret',
    'postgresql://user:se@cret@db.example.test/postgres',
    'postgresql://:secret@db.example.test/postgres',
    'postgresql://user:sec\nret@db.example.test/postgres',
  ]) {
    const result = check('database', value);
    expect(result.status, value).toBe(1);
    expect(result.arguments, value).toBe('');
  }
});

test.each([
  ['no user name', 'postgresql://db.example.test/ledger'],
  ['two hosts', 'postgresql://user:secret@db.example.test,other.example.test/ledger'],
  ['an IPv6 host', 'postgresql://user:secret@[2001:db8::7]:5432/ledger'],
  ['a repeated option', 'postgresql://user:secret@db.example.test/ledger?sslmode=require&sslmode=disable'],
])('an address with %s, which the migration push refuses, fails and is not printed', (_, value) => {
  const result = check('database', value);
  expect(result.status).toBe(1);
  expect(result.arguments).toBe('');
  expect(result.output).toContain('::error title=proof::CREDENTIAL ');
  expect(result.output).not.toMatch(/user:|secret|example|2001|ledger|require|disable/);
});

test('a bearer token and an endpoint token reach curl in its config, never in its arguments', () => {
  const bearer = check('bearer', 'bearer-token-value', 'https://api.example.test/');
  expect(bearer.status, bearer.output).toBe(0);
  const endpoint = check('endpoint', 'endpoint-token-value', 'https://app.example.test/api/health');
  expect(endpoint.status, endpoint.output).toBe(0);
  expect(endpoint.arguments).not.toContain('token-value');
  expect(endpoint.config).toBe(
    'header = "Authorization: Bearer bearer-token-value"\nheader = "x-health-check-token: endpoint-token-value"\n',
  );
});

test('a read-only query token posts select 1 with the token in its config only', () => {
  const result = check('read-only-query', 'query-token-value', 'https://api.example.test/read-only');
  expect(result.status, result.output).toBe(0);
  expect(result.arguments).toContain('-X POST');
  expect(result.arguments).toContain('{"query":"select 1"}');
  expect(result.arguments).not.toContain('query-token-value');
  expect(result.output).not.toContain('query-token-value');
  expect(result.config).toBe('header = "Authorization: Bearer query-token-value"\n');
});

// The date recorded for a credential in credential-expiry.tsv, as the script reads it.
function recorded(credential: string): string {
  const rows = readFileSync(join(script, '../credential-expiry.tsv'), 'utf8').split('\n');
  const date = rows.map((row) => row.split('\t')).find(([name]) => name === credential)?.[2];
  if (!date) throw new Error(`${credential} has no recorded date.`);
  return date;
}

const github = (headers: string) =>
  check('bearer', 'token-value', 'https://api.github.com/repos/owner/repo', {
    variable: 'SIBLING_REPOSITORIES_TOKEN',
    headers,
  });
const vercel = (variable: string, token: object) =>
  check('bearer', 'token-value', 'https://api.vercel.com/v9/projects/example', {
    variable,
    body: JSON.stringify({ token }),
  });

test('a GitHub token passes only when GitHub reports the recorded expiry date', () => {
  const date = recorded('SIBLING_REPOSITORIES_TOKEN');
  for (const name of ['github-authentication-token-expiration', 'GitHub-Authentication-Token-Expiration']) {
    const same = github(`HTTP/2 200\r\n${name}: ${date} 06:14:56 UTC\r\n`);
    expect(same.status, same.output).toBe(0);
  }
  const other = github('github-authentication-token-expiration: 2020-01-02 06:14:56 UTC\r\n');
  expect(other.status).toBe(1);
  expect(other.output).toContain(
    `SIBLING_REPOSITORIES_TOKEN works and expires on 2020-01-02, but credential-expiry.tsv says ${date}.`,
  );
  const silent = github('HTTP/2 200\r\n');
  expect(silent.status).toBe(1);
  expect(silent.output).toContain('reported no expiry date for SIBLING_REPOSITORIES_TOKEN');
});

test('each Vercel token passes only when Vercel reports its recorded expiry date', () => {
  for (const variable of ['VERCEL_TOKEN', 'PROD_WATCH_VERCEL_TOKEN']) {
    const date = recorded(variable);
    const same = vercel(variable, { expiresAt: Date.parse(`${date}T12:35:08Z`) });
    expect(same.status, same.output).toBe(0);
    expect(same.arguments).toContain('https://api.vercel.com/v5/user/tokens/current');
    expect(same.arguments).not.toContain('token-value');
    const other = vercel(variable, { expiresAt: Date.parse('2020-01-02T12:35:08Z'), name: 'a token name' });
    expect(other.status).toBe(1);
    expect(other.output).toContain(
      `${variable} works and expires on 2020-01-02, but credential-expiry.tsv says ${date}.`,
    );
    expect(other.output).not.toContain('a token name');
    const never = vercel(variable, {});
    expect(never.status).toBe(1);
    expect(never.output).toContain(`reported no expiry date for ${variable}`);
  }
});
