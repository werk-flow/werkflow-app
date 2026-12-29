import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { ALLOWED_ANDROID_PERMISSIONS } from '../../apps/mobile/e2e/permissions';
import { checkStagingManifest } from '../../scripts/ci/phone-apk';
import { checkAndroidArchive } from '../../scripts/ci/phone-binary-check';
import { readWorkflow } from '../testing/ci-workflow';
import { temporaryDirectory } from '../testing/temporary-directory';

const project = 'https://u.expo.dev/bf08a3e9-a3ef-4ce4-bb22-8f9573a9cb79';
const manifest = `<manifest xmlns:android="http://schemas.android.com/apk/res/android"
  android:versionCode="42" package="app.werkflow.mobile.staging">
  <uses-sdk android:targetSdkVersion="36"/>
  ${Object.keys(ALLOWED_ANDROID_PERMISSIONS)
    .map((name) => `<uses-permission android:name="${name}"/>`)
    .join('\n')}
  <application>
    <meta-data android:name="expo.modules.updates.ENABLED" android:value="true"/>
    <meta-data android:name="expo.modules.updates.EXPO_UPDATE_URL" android:value="${project}"/>
    <meta-data android:name="expo.modules.updates.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY"
      android:value="{&quot;expo-channel-name&quot;:&quot;staging&quot;}"/>
  </application>
</manifest>`;

test('the compiled APK must have the staging id, release permissions, build number and native update destination', () => {
  checkStagingManifest(manifest, '42', project);
  for (const [from, to] of [
    ['.staging', ''],
    ['versionCode="42"', 'versionCode="41"'],
    ['CAMERA', 'READ_CONTACTS'],
    ['<application>', '<application android:debuggable="true">'],
    ['true', 'false'],
    [project, 'https://example.org'],
    ['staging&quot;', 'production&quot;'],
    ['expo-channel-name', 'other'],
  ] as const)
    expect(() => checkStagingManifest(manifest.replace(from, to), '42', project), from).toThrow();
});

test('apkanalyzer prints raw JSON quotes but the APK still has to use the staging channel', () => {
  const raw = manifest.replaceAll('&quot;', '"');
  checkStagingManifest(raw, '42', project);
  expect(() => checkStagingManifest(raw.replace('"staging"', '"production"'), '42', project)).toThrow(
    'The APK must receive only staging updates.',
  );
});

test.each(['apk', 'aab'] as const)(
  'the %s must have release bytecode and aligned SQLite libraries in its own layout',
  (format) => {
    const path = join(temporaryDirectory('android-archive-'), 'fixture.zip');
    const fixture = (fault: string) =>
      execFileSync('python3', [
        '-I',
        '-c',
        `
import struct, sys, zipfile
path, kind, fault = sys.argv[1:]
base = 'base/' if kind == 'aab' else ''
library = bytearray(120)
library[:6] = bytes([127, 69, 76, 70, 2, 1])
struct.pack_into('<Q', library, 32, 64)
struct.pack_into('<HH', library, 54, 56, 1)
struct.pack_into('<I', library, 64, 1)
struct.pack_into('<Q', library, 112, 4096 if fault == 'pages' else 16384)
with zipfile.ZipFile(path, 'w') as archive:
    archive.writestr(base + 'assets/app.config', '{}')
    archive.writestr('base/dex/classes.dex' if base else 'classes.dex',
                     'Lexpo/modules/devmenu/DevMenuFragment;' if fault == 'debug' else 'stub')
    for abi in ['armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64']:
        archive.writestr(base + 'lib/' + abi + '/libexpo-sqlite.so', library)
`,
        path,
        format,
        fault,
      ]);
    fixture('valid');
    expect(checkAndroidArchive(path, format).embedded).toEqual({});
    fixture('debug');
    expect(() => checkAndroidArchive(path, format)).toThrow('developer menu');
    fixture('pages');
    expect(() => checkAndroidArchive(path, format)).toThrow('below 16 KB');
  },
);

const workflow = readWorkflow('phone-apk.yml');
test('only the direct APK build disables template signing, without editing generated Android files', () => {
  const build = workflow.step('build', 'Build an unsigned release for every Android architecture').run;
  expect(build).toContain('--init-script');
  expect(build).toContain('signingConfig = null');
  expect(build).not.toContain('app/build.gradle');
});

test('direct installs stop before the first Play build number', () => {
  const cwd = temporaryDirectory('apk-number-');
  const limit = 'Reserve a direct install build number';
  const store = readWorkflow('phone-store.yml');
  expect(store.step('build', 'Check the release commit and reserve a higher build number').run).toContain(
    '1000 + GITHUB_RUN_NUMBER',
  );
  for (const number of ['1', '1000', '1001']) {
    const file = join(cwd, number);
    const run = workflow.runStep('build', limit, {
      cwd,
      env: { GITHUB_RUN_NUMBER: number, GITHUB_ENV: file },
    });
    expect(run.passed).toBe(number !== '1001');
    if (run.passed) expect(readFileSync(file, 'utf8').trim()).toBe(`APP_BUILD_NUMBER=${number}`);
  }
});
const steps = (job: string) =>
  z.array(z.record(z.string(), z.unknown())).parse(workflow.at('jobs', job, 'steps'));

test('only a manual protected main build may sign, without checkout, app code or repository permissions on the signer', () => {
  expect(workflow.at('on')).toEqual({ workflow_dispatch: null });
  expect(workflow.at('permissions')).toEqual({});
  expect(workflow.at('jobs', 'build', 'permissions')).toEqual({ contents: 'read' });
  expect(workflow.at('jobs', 'build', 'env', 'APP_VARIANT')).toBe('staging');
  expect(workflow.at('jobs', 'build', 'environment')).toBeUndefined();
  expect(JSON.stringify(workflow.at('jobs', 'build'))).not.toContain('secrets.');
  expect(steps('build')[0]?.with).toEqual({ ref: '${{ github.sha }}', 'persist-credentials': false });
  for (const job of ['build', 'sign']) {
    expect(workflow.text('jobs', job, 'if').trim()).toBe(
      "github.repository == 'werk-flow/werkflow-app' && github.ref == 'refs/heads/main' && github.ref_protected && github.run_attempt == '1'",
    );
    expect(workflow.at('jobs', job, 'runs-on')).toBe('ubuntu-24.04');
    const uploads = steps(job).filter((step) => String(step.uses).startsWith('actions/upload-artifact@'));
    const name = job === 'build' ? 'unsigned' : 'staging';
    expect(uploads.map((step) => step.with)).toEqual([
      {
        name,
        path: `${name}.cms`,
        'retention-days': 1,
        'if-no-files-found': 'error',
        'compression-level': 0,
      },
    ]);
  }
  expect(workflow.at('jobs', 'sign', 'needs')).toBe('build');
  expect(workflow.at('jobs', 'sign', 'permissions')).toBeUndefined();
  expect(workflow.at('jobs', 'sign', 'environment')).toBe('phone-staging');
  const signer = steps('sign');
  expect(signer.flatMap((step) => (step.uses ? [String(step.uses).split('@')[0]] : []))).toEqual([
    'actions/download-artifact',
    'actions/upload-artifact',
  ]);
  expect(signer[0]?.with).toEqual({ name: 'unsigned', path: 'input' });
  expect(JSON.stringify(signer)).not.toMatch(/checkout|gradle|\.\/scripts|bun |npm |gh release/);
  expect(JSON.stringify(signer).match(/secrets\.\w+/g)).toEqual([
    'secrets.STAGING_APK_KEY',
    'secrets.ANDROID_UPLOAD_STORE',
    'secrets.ANDROID_UPLOAD_PASSWORD',
  ]);
});

const inspect = 'Decrypt and verify the checked staging build';
const sign = 'Sign and verify';
const seal = 'Encrypt for the owner';
function signingRun(overrides: Record<string, string>) {
  const cwd = temporaryDirectory('apk-sign-');
  const tools = join(cwd, 'build-tools/36.0.0');
  mkdirSync(tools, { recursive: true });
  mkdirSync(join(cwd, 'input'));
  writeFileSync(join(cwd, 'input/unsigned.cms'), 'stub');
  function stub(path: string, body: string) {
    writeFileSync(join(cwd, path), '#!/bin/bash\nset -eu\n' + body, { mode: 0o700 });
  }
  stub(
    'openssl',
    `echo "$*" >> calls
if [[ $2 == -decrypt ]]; then printf unsigned > unsigned.apk; else printf ciphertext > staging.cms; fi`,
  );
  stub(
    'build-tools/36.0.0/aapt2',
    `[[ "$*" == "dump badging unsigned.apk" ]]
echo "package: name='$ID' versionCode='$APK_NUMBER' versionName='0.1.0'"
if [[ $DEBUGGABLE == true ]]; then echo application-debuggable; fi
exit "$BADGING_EXIT"`,
  );
  stub(
    'unzip',
    `echo '{"extra":{"variant":"staging"},"updates":{"requestHeaders":{"expo-channel-name":"staging"}}}'`,
  );
  stub(
    'build-tools/36.0.0/apksigner',
    `
echo "$*" >> calls
if [[ $1 == sign ]]; then printf signed > staging.apk; else exit "$VERIFY"; fi`,
  );
  const env = {
    PATH: `${cwd}:${process.env.PATH}`,
    ANDROID_HOME: cwd,
    RUNNER_TEMP: cwd,
    GITHUB_STEP_SUMMARY: join(cwd, 'summary'),
    GITHUB_RUN_NUMBER: '42',
    APK_NUMBER: '42',
    DEBUGGABLE: 'false',
    BADGING_EXIT: '0',
    ID: 'app.werkflow.mobile.staging',
    VERIFY: '0',
    STAGING_APK_KEY: 'sentinel-private',
    STAGING_APK_CERT: 'stub',
    ANDROID_UPLOAD_STORE: Buffer.from('stub').toString('base64'),
    ANDROID_UPLOAD_PASSWORD: 'sentinel-password',
    DIGEST: new Bun.CryptoHasher('sha256').update('unsigned').digest('hex'),
    ...overrides,
  };
  const names = [inspect, sign, seal];
  for (const name of names) {
    const run = workflow.runStep('sign', name, { cwd, env });
    expect(run.output).not.toContain('sentinel-');
    if (!run.passed) return { stopped: name, cwd, output: run.output };
  }
  return { stopped: null, cwd, output: '' };
}

test('a different digest, failed APK inspection or invalid signature stops delivery', () => {
  for (const override of [
    { DIGEST: 'a'.repeat(64) },
    { ID: 'app.werkflow.mobile' },
    { APK_NUMBER: '41' },
    { DEBUGGABLE: 'true' },
    { BADGING_EXIT: '1' },
    { GITHUB_RUN_NUMBER: '1001', APK_NUMBER: '1001' },
    { VERIFY: '1' },
  ]) {
    const run = signingRun(override);
    expect(run.stopped).toBe(override.VERIFY ? sign : inspect);
    expect(readdirSync(run.cwd)).not.toContain('staging.cms');
    expect(readdirSync(run.cwd)).not.toContain('upload.p12');
  }
});

test('the runner signs the checked input, verifies the result and encrypts only the signed file', () => {
  const run = signingRun({});
  expect(run.stopped, run.output).toBeNull();
  const calls = readFileSync(join(run.cwd, 'calls'), 'utf8');
  expect(calls).not.toContain('sentinel-');
  expect(calls).toMatch(
    /sign .*--ks-pass env:ANDROID_UPLOAD_PASSWORD .*--out staging.apk unsigned.apk\nverify .*staging.apk\ncms -encrypt .* -in staging.apk -out staging.cms/,
  );
  expect(readdirSync(run.cwd)).not.toContain('upload.p12');
  expect(readFileSync(join(run.cwd, 'staging.cms'), 'utf8')).toBe('ciphertext');
});
