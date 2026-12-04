// Rule test: an unreachable SQL target fails the launcher without a passing assertion file.
import { expect, test } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';

function runSqlLauncher(docker: string) {
  const repository = resolve(import.meta.dir, '../../..');
  const fixture = temporaryDirectory('sql-launcher-');
  execFileSync('git', ['init', '--quiet', fixture]);
  writeFileSync(join(fixture, 'assertions.sql'), 'select 42;\n');
  writeFileSync(join(fixture, 'docker'), `#!/bin/sh\n${docker}\n`, { mode: 0o755 });

  return spawnSync(process.execPath, [join(repository, 'scripts/run-sql-assertions.ts'), 'assertions.sql'], {
    cwd: fixture,
    env: {
      NODE_ENV: 'test',
      PATH: [fixture, process.env.PATH ?? ''].join(delimiter),
      WERKFLOW_TEST_LOCK_TOKEN: process.env.WERKFLOW_TEST_LOCK_TOKEN,
      WERKFLOW_TEST_LOCK_PATH: process.env.WERKFLOW_TEST_LOCK_PATH,
      // Git resolves the launcher's stack lock in the fixture, independent of the shared stack.
      GIT_DIR: join(fixture, '.git'),
    },
    encoding: 'utf8',
  });
}

test('a Docker connection failure exits nonzero and reports the SQL file without a pass', () => {
  const result = runSqlLauncher(`echo 'failed to connect to the docker API: missing socket' >&2
exit 1`);

  expect(result.status).toBe(1);
  expect(result.stderr).toContain('failed to connect to the docker API: missing socket');
  expect(result.stderr).toContain('SQL assertions failed with exit code 1: assertions.sql');
  expect(result.stdout).not.toContain('passed');
});

test('a working SQL target receives the assertion file on stdin and reports its pass', () => {
  const result = runSqlLauncher(`[ "$#" -eq 10 ] &&
  [ "$1" = "exec" ] &&
  [ "$2" = "-i" ] &&
  [ "$3" = "supabase_db_werkflow-app" ] &&
  [ "$4" = "psql" ] &&
  [ "$5" = "-U" ] &&
  [ "$6" = "postgres" ] &&
  [ "$7" = "-d" ] &&
  [ "$8" = "postgres" ] &&
  [ "$9" = "-v" ] &&
  [ "\${10}" = "ON_ERROR_STOP=1" ] &&
  [ "$(cat)" = "select 42;" ]`);

  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('[test:sql:assertions] passed');
});
