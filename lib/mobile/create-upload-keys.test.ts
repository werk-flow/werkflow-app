// check:changed scans scripts/ops/create-upload-keys.sh
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from '../testing/temporary-directory';

const script = resolve(import.meta.dir, '../../scripts/ops/create-upload-keys.sh');

function runOwner(input: string, extra: Record<string, string> = {}) {
  const dir = temporaryDirectory('owner-upload-');
  // No fallback to a real account, random source or key generator.
  for (const command of ['mktemp', 'tar', 'base64', 'tr', 'rm', 'cat', 'grep'])
    symlinkSync(Bun.which(command) ?? '', join(dir, command));
  function fake(command: string, body: string) {
    writeFileSync(
      join(dir, command),
      `#!/bin/bash
set -eu
echo "${command} $*" >> "$TMPDIR/calls"
${body}
`,
      { mode: 0o700 },
    );
  }
  fake(
    'openssl',
    `
if [[ $1 == rand ]]; then echo sentinel-password; exit; fi
while (( $# )); do
  case "$1" in
    -keyout) echo sentinel-private > "$2" ;;
    -out) echo public > "$2" ;;
  esac
  shift
done`,
  );
  fake(
    'keytool',
    `
while (( $# )); do
  if [[ $1 == -keystore ]]; then echo "stub-$2" > "$2"; exit; fi
  shift
done
exit 1`,
  );
  fake(
    'gh',
    `
case "$1 $2" in
  'api '*/deployment-branch-policies) echo "\${PROTECTION:-main}" ;;
  'api '*) echo "\${SELECTED:-true}" ;;
  'secret list'|'variable list') echo "\${EXISTING:-}" ;;
  'secret set'|'variable set')
    [[ -z "\${FAIL:-}" || "$3" != "$FAIL" ]] || exit 1
    if [[ $1 == variable ]]; then cat > "$TMPDIR/$3"; else cat > "$TMPDIR/$3-\${!#}"; fi ;;
  *) exit 1 ;;
esac`,
  );
  const run = spawnSync('/bin/bash', [script], {
    cwd: dir,
    env: { NODE_ENV: 'test', PATH: dir, TMPDIR: dir, ...extra },
    input,
    encoding: 'utf8',
  });
  const calls = join(dir, 'calls');
  const log = existsSync(calls) ? readFileSync(calls, 'utf8') : '';
  expect(run.stdout + run.stderr + log).not.toContain('sentinel-');
  expect(readdirSync(dir).filter((entry) => entry.startsWith('werkflow-'))).toEqual([]);
  return { status: run.status, log, dir, output: run.stdout + run.stderr };
}

test('owner setup requires confirmation, a main-only environment and unused names before generating anything', () => {
  for (const env of [
    { CI: 'true' },
    { SELECTED: 'false' },
    { PROTECTION: 'main\ntags' },
    { EXISTING: 'ANDROID_UPLOAD_STORE' },
    { EXISTING: 'STAGING_APK_CERT' },
  ]) {
    const run = runOwner('CREATE\nSAVED\n', env);
    expect(run.status).not.toBe(0);
    expect(run.log).not.toMatch(/keytool|openssl| set /);
  }
  expect(runOwner('').log).not.toMatch(/keytool|openssl| set /);
});

test('nothing goes to GitHub before the owner confirms the backup, even on EOF', () => {
  const run = runOwner('CREATE\n');
  expect(run.status).not.toBe(0);
  expect(run.log).toContain('keytool');
  expect(run.log).not.toContain(' set ');
});

test('each upload store goes to its own environment by stdin and only the delivery certificate is public', () => {
  const run = runOwner('CREATE\nSAVED\n');
  expect(run.status, run.output).toBe(0);
  expect(run.log.match(/keytool -genkeypair/g)).toHaveLength(2);
  for (const lane of ['phone-staging', 'production']) {
    const store = readFileSync(join(run.dir, 'ANDROID_UPLOAD_STORE-' + lane), 'utf8');
    expect(Buffer.from(store, 'base64').toString()).toContain(lane + '.p12');
    expect(readFileSync(join(run.dir, 'ANDROID_UPLOAD_PASSWORD-' + lane), 'utf8').trim()).toBe(
      'sentinel-password',
    );
  }
  expect(run.log.match(/gh variable set .*/g)).toEqual([
    'gh variable set STAGING_APK_CERT --repo werk-flow/werkflow-app',
  ]);
  expect(readFileSync(join(run.dir, 'STAGING_APK_CERT'), 'utf8').trim()).toBe('public');
  expect(run.log).toContain(
    'gh secret set STAGING_APK_KEY --repo werk-flow/werkflow-app --env phone-staging',
  );
  expect(run.log).not.toContain('--body');
  expect(run.log).toContain('-storepass:file');
});

test('a failed upload stops setup and removes its temporary files', () => {
  const run = runOwner('CREATE\nSAVED\n', { FAIL: 'ANDROID_UPLOAD_PASSWORD' });
  expect(run.status).not.toBe(0);
  expect(run.log).toContain('gh secret set ANDROID_UPLOAD_PASSWORD');
  expect(run.log).not.toContain('gh variable set');
});
