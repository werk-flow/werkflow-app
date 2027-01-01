// check:changed scans .github/scripts/deploy-edge-functions.sh
// Rule test: the edge function deploy (.github/scripts/deploy-edge-functions.sh) repeats a deploy
// that Supabase's API dropped or could not serve, a bounded number of times, and never one it refused.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from './temporary-directory';

const script = resolve(import.meta.dir, '../../.github/scripts/deploy-edge-functions.sh');

// The n-th deploy prints line n of $STUB/failures on stderr and fails; past the last line it succeeds.
const SUPABASE_STUB = `#!/usr/bin/env bash
echo "$*" >> "$STUB/deploys.log"
failure="$(sed -n "$(wc -l < "$STUB/deploys.log")p" "$STUB/failures")"
test -z "$failure" || { echo "$failure" >&2; exit 1; }
`;

function deploy(failures: string[]) {
  const stub = temporaryDirectory('edge-functions-deploy-');
  writeFileSync(join(stub, 'supabase'), SUPABASE_STUB);
  writeFileSync(join(stub, 'sleep'), '#!/usr/bin/env bash\necho "$1" >> "$STUB/sleep.log"\n');
  for (const name of ['supabase', 'sleep']) chmodSync(join(stub, name), 0o755);
  writeFileSync(join(stub, 'failures'), failures.map((line) => `${line}\n`).join(''));
  mkdirSync(join(stub, 'supabase-source/supabase/functions/health'), { recursive: true });
  const result = spawnSync('bash', [script, 'project-ref', '--present-only'], {
    cwd: join(stub, 'supabase-source'),
    encoding: 'utf8',
    env: { NODE_ENV: 'test', PATH: `${stub}:${process.env.PATH}`, STUB: stub },
  });
  const read = (name: string) =>
    existsSync(join(stub, name)) ? readFileSync(join(stub, name), 'utf8').trim().split('\n') : [];
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
    deploys: read('deploys.log'),
    sleeps: read('sleep.log'),
  };
}

const dropped = 'failed to deploy function: TransportError';
const badGateway = 'unexpected deploy status 502: {"title":"Error 502: Bad gateway","status":502}';

test('a deploy whose connection dropped or that met a 5xx goes out again unchanged', () => {
  const result = deploy([dropped, badGateway]);
  expect(result.status, result.output).toBe(0);
  expect(result.sleeps).toEqual(['10', '30']);
  expect(result.deploys).toEqual(
    Array(3).fill('functions deploy health --project-ref project-ref --use-api --no-verify-jwt'),
  );
});

test('an API that stays down fails the step after four attempts and shows its answer', () => {
  const result = deploy(Array(9).fill(badGateway));
  expect(result.status).toBe(1);
  expect(result.sleeps).toEqual(['10', '30', '60']);
  expect(result.deploys).toHaveLength(4);
  expect(result.output).toContain(badGateway);
});

test('a refusal, or a rate limit the CLI has already waited out, fails at once', () => {
  for (const refusal of [
    'unexpected deploy status 401: {"message":"Unauthorized"}',
    'unexpected deploy status 400: {"message":"Failed to bundle the function"}',
    'unexpected deploy status 429: {"message":"Too many requests"}',
  ]) {
    const result = deploy([refusal]);
    expect(result.status).toBe(1);
    expect(result.deploys).toHaveLength(1);
    expect(result.sleeps).toEqual([]);
  }
});
