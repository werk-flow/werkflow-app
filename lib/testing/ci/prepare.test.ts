// The environment steps a CI job takes before its body (scripts/ci/prepare.ts), run against
// stub commands: the stack's start, which never tests against another job's schema and never publishes
// a port beyond loopback, and the sibling clones.
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const PREPARE = resolve(import.meta.dir, '../../../scripts/ci/prepare.ts');

// The stack's commands. `docker ps` prints $STUB/containers (empty: no stack runs); `supabase start`
// writes $STUB/started-containers there, as the CLI's containers would appear, or fails with the text of
// $STUB/start.fail. Each line of $STUB/held is one answer of `ss`: a connection that holds a stack port.
const STACK_STUBS: Record<string, string> = {
  docker: `#!/usr/bin/env bash
echo "docker $*" >> "$STUB/calls"
case "$1 $2" in
  'ps --filter') cat "$STUB/containers" 2> /dev/null || true ;;
  'network inspect') exit 1 ;;
  *) ;;
esac
`,
  supabase: `#!/usr/bin/env bash
echo "supabase $*" >> "$STUB/calls"
case "$1" in
  --version) echo 2.122.1 ;;
  start)
    if test -e "$STUB/start.fail"; then cat "$STUB/start.fail" >&2; exit 1; fi
    cp "$STUB/started-containers" "$STUB/containers" ;;
  stop) : > "$STUB/containers" ;;
  status) printf '%s\\n' 'API_URL="http://127.0.0.1:54321"' 'PUBLISHABLE_KEY="publishable"' 'SECRET_KEY="secret"' \\
    'S3_PROTOCOL_ACCESS_KEY_ID="access"' 'S3_PROTOCOL_ACCESS_KEY_SECRET="access-secret"' 'STORAGE_S3_URL="http://127.0.0.1:54321/storage/v1/s3"' ;;
esac
`,
  sudo: `#!/usr/bin/env bash
echo "sudo $*" >> "$STUB/calls"
if test "$4" = ss && test -s "$STUB/held"; then
  head -n 1 "$STUB/held"
  sed -i.done 1d "$STUB/held"
fi
`,
  sleep: `#!/usr/bin/env bash
echo "sleep $*" >> "$STUB/calls"
`,
  curl: `#!/usr/bin/env bash
echo '204 0.01s'
`,
};

let stub = '';
let repository = '';

beforeEach(() => {
  // Resolved, as the step's own working directory is: macOS links /var to /private/var.
  stub = realpathSync(mkdtempSync(join(tmpdir(), 'ci-prepare-')));
  for (const [name, script] of Object.entries(STACK_STUBS)) {
    writeFileSync(join(stub, name), script);
    chmodSync(join(stub, name), 0o755);
  }
  writeFileSync(join(stub, 'env'), '');
  repository = join(stub, 'repository');
  mkdirSync(join(repository, 'supabase'), { recursive: true });
  writeFileSync(join(repository, 'supabase/config.toml'), 'project_id = "werkflow-app"\n');
});

afterEach(() => rmSync(stub, { recursive: true, force: true }));

const read = (file: string): string =>
  existsSync(join(stub, file)) ? readFileSync(join(stub, file), 'utf8') : '';

function prepare(step: string, env: Record<string, string>): { passed: boolean; output: string } {
  const ran = spawnSync(process.execPath, [PREPARE, step], {
    cwd: repository,
    encoding: 'utf8',
    // Only these variables: no CI variable of the test's own run reaches the step.
    env: {
      NODE_ENV: 'test',
      PATH: `${stub}:${process.env.PATH}`,
      HOME: stub,
      STUB: stub,
      GITHUB_ENV: join(stub, 'env'),
      ...env,
    },
  });
  return { passed: ran.status === 0, output: `${ran.stdout}${ran.stderr}` };
}

const LOOPBACK = 'supabase_db_werkflow-app 127.0.0.1:54322->5432/tcp\n';

test("a stack that already runs fails the step, so no job tests another's schema", () => {
  writeFileSync(join(stub, 'containers'), LOOPBACK);
  writeFileSync(join(stub, 'started-containers'), LOOPBACK);
  const refused = prepare('stack', {});
  expect(refused.passed).toBe(false);
  expect(refused.output).toContain('A stack of the project runs already');
  expect(read('calls')).not.toContain('supabase stop');
  expect(read('calls')).not.toContain('supabase start');
});

test('the stack waits for a port a closed connection still holds, then starts once', () => {
  writeFileSync(join(stub, 'started-containers'), LOOPBACK);
  const closed = 'TIME-WAIT 0 0 127.0.0.1:54322 127.0.0.1:40000\n';
  writeFileSync(join(stub, 'held'), closed.repeat(2));
  const started = prepare('stack', {});
  expect(started.output).toContain('Holds a port of the stack: TIME-WAIT 127.0.0.1:54322 no process');
  expect(started.passed).toBe(true);
  const calls = read('calls');
  expect(calls.match(/^sleep 1$/gm)).toHaveLength(2);
  expect(calls.lastIndexOf('sleep 1')).toBeLessThan(calls.indexOf('supabase start'));
  expect(calls.match(/^supabase start/gm)).toHaveLength(1);
});

test('a migration that fails ends the step at the first start, with its own error', () => {
  writeFileSync(join(stub, 'started-containers'), LOOPBACK);
  writeFileSync(join(stub, 'start.fail'), 'ERROR: relation "missing" does not exist (SQLSTATE 42P01)\n');
  const started = prepare('stack', {});
  expect(started.passed).toBe(false);
  expect(started.output).toContain('SQLSTATE 42P01');
  const calls = read('calls');
  expect(calls.match(/^supabase start/gm)).toHaveLength(1);
  expect(calls).not.toContain('sleep');
  expect(existsSync(join(repository, '.env.local-stack-backup'))).toBe(false);
});

test('a stack port published beyond loopback fails the start', () => {
  writeFileSync(join(stub, 'started-containers'), 'supabase_kong_werkflow-app 0.0.0.0:54321->8000/tcp\n');
  const started = prepare('stack', {});
  expect(started.passed).toBe(false);
  expect(started.output).toContain('published on every address');
  expect(read('calls')).toContain(
    'docker network create --label com.supabase.cli.project=werkflow-app --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 supabase_network_werkflow-app',
  );
  expect(existsSync(join(repository, '.env.local-stack-backup'))).toBe(false);
});

test("the stack's environment is recorded, and a job that finds the record starts no second stack", () => {
  writeFileSync(join(stub, 'started-containers'), LOOPBACK);
  expect(prepare('stack-environment', {}).passed).toBe(true);
  expect(read('calls').match(/^supabase start/gm)).toHaveLength(1);
  const recorded = readFileSync(join(repository, '.env.local-stack-backup'), 'utf8');
  expect(recorded).toContain('NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321\n');
  expect(recorded).toContain('R2_ENDPOINT=http://127.0.0.1:54321/storage/v1/s3\n');

  writeFileSync(join(stub, 'calls'), '');
  writeFileSync(join(stub, 'env'), '');
  expect(prepare('stack-environment', {}).passed).toBe(true);
  expect(readFileSync(join(repository, '.env.local-stack-backup'), 'utf8')).toBe(recorded);
  expect(read('calls')).toBe('');
  expect(read('env')).toBe('');
});

test('the siblings step clones both repositories beside the checkout, and the token is in no argument', () => {
  // git as a stub that records each clone and makes its destination, so no network is used.
  const tools = join(stub, 'tools');
  mkdirSync(tools);
  writeFileSync(
    join(tools, 'git'),
    `#!/usr/bin/env bash\necho "$* config:\${GIT_CONFIG_KEY_0:-none}" >> "$STUB/git.calls"\nmkdir -p "\${@: -1}"\n`,
  );
  chmodSync(join(tools, 'git'), 0o755);
  const ran = prepare('siblings', {
    PATH: `${tools}:${stub}:${process.env.PATH}`,
    SIBLING_REPOSITORIES_TOKEN: 'sibling-token',
  });
  expect(ran.passed, ran.output).toBe(true);
  expect(read('git.calls').trim().split('\n')).toEqual([
    `clone --quiet --depth 1 https://github.com/werk-flow/werkflow-website ${join(stub, 'werkflow-website')} config:none`,
    `clone --quiet --depth 1 https://github.com/werk-flow/werkflow-business ${join(stub, 'werkflow-business')} config:http.https://github.com/.extraheader`,
  ]);
  expect(read('git.calls')).not.toContain('sibling-token');
  expect(read('env')).toBe('');
});

test('each sibling clone in place is kept and each missing one made; without the token business is marked unreadable', () => {
  // ci.yml's own step cloned both: nothing more to do, and nothing marked.
  mkdirSync(join(stub, 'werkflow-website'));
  mkdirSync(join(stub, 'werkflow-business'));
  expect(prepare('siblings', {}).passed).toBe(true);
  expect(read('env')).toBe('');
  // Only the website is in place and no token is given: the business clone is marked, not skipped silently.
  rmSync(join(stub, 'werkflow-business'), { recursive: true });
  const marked = prepare('siblings', {});
  expect(marked.passed).toBe(true);
  expect(read('env')).toBe('WERKFLOW_UNREADABLE_SIBLINGS=werkflow-business\n');
  expect(existsSync(join(stub, 'werkflow-business'))).toBe(false);
});
