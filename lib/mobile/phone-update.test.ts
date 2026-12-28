import { expect, test } from 'bun:test';
import {
  buildStatus,
  checkExpoDestination,
  checkStagingConfig,
  matchesStoreBuild,
  stagingRequest,
  updateCommand,
} from '../../scripts/ci/phone-update';
import { readWorkflow } from '../testing/ci-workflow';

const projectId = 'bf08a3e9-a3ef-4ce4-bb22-8f9573a9cb79';
const runtime = 'd'.repeat(40);
const digest = 'a'.repeat(64);
const input = { platform: 'android', sha: 'b'.repeat(40), rollback: null } as const;
const config = {
  owner: 'werk-flow',
  slug: 'werkflow',
  extra: { variant: 'staging', eas: { projectId } },
  updates: {
    enabled: true,
    url: `https://u.expo.dev/${projectId}`,
    requestHeaders: { 'expo-channel-name': 'staging' },
  },
  android: { package: 'app.werkflow.mobile.staging' },
  ios: { bundleIdentifier: 'app.werkflow.mobile.staging' },
  runtimeVersion: { policy: 'fingerprint' },
};

test('the dispatched commit and platform cannot be replaced or sent to customers', () => {
  const env = {
    APP_VARIANT: 'staging',
    COMMIT: input.sha,
    GITHUB_SHA: input.sha,
    ROLLOUT: '100',
    PLATFORM: 'android',
  };
  expect(stagingRequest(env, input.sha)).toEqual(input);
  for (const change of [
    { APP_VARIANT: 'production' },
    { PLATFORM: 'all' },
    { ROLLOUT: '0' },
    { COMMIT: runtime },
    { GITHUB_SHA: runtime },
  ])
    expect(() => stagingRequest({ ...env, ...change }, input.sha)).toThrow();
  expect(() => stagingRequest(env, runtime)).toThrow();
});

test('a staging export must identify the staging build, channel and project before looking for tags', () => {
  expect(checkStagingConfig(config)).toEqual(config);
  for (const change of [
    { extra: { ...config.extra, variant: 'production' } },
    { updates: { ...config.updates, requestHeaders: { 'expo-channel-name': 'production' } } },
    { updates: { ...config.updates, url: 'https://u.expo.dev/other' } },
    { android: { package: 'app.werkflow.mobile' } },
    { ios: { ...config.ios, runtimeVersion: 'other' } },
    { slug: 'other' },
    { owner: 'other' },
    { runtimeVersion: runtime },
  ])
    expect(() => checkStagingConfig({ ...config, ...change })).toThrow();
});

test('a runtime qualifies only on a numbered staging tag for that platform with unambiguous fields', () => {
  const name = 'phone/android/staging/1042';
  const annotation = `variant=staging\nchannel=staging\nruntime=${runtime}\n`;
  expect(matchesStoreBuild('android', runtime, name, annotation)).toBe(true);
  expect(matchesStoreBuild('ios', runtime, name, annotation)).toBe(false);
  for (const tag of ['phone/android/production/1042', name + 'a', name + '/1'])
    expect(matchesStoreBuild('android', runtime, tag, annotation)).toBe(false);
  for (const message of [
    '',
    annotation.trim() + '1',
    annotation + 'channel=production',
    annotation.replace('variant=staging', 'variant=production'),
  ])
    expect(matchesStoreBuild('android', runtime, name, message)).toBe(false);
});

test('only a store build of another runtime counts as missing, never the time before the first one', () => {
  const tag = (value: string) =>
    `phone/ios/staging/7\0commit\0variant=staging\nchannel=staging\nruntime=${value}\n\0\n`;
  expect(buildStatus('ios', runtime, '')).toBe('none');
  expect(buildStatus('ios', runtime, tag(input.sha))).toBe('missing');
  expect(buildStatus('ios', runtime, tag(input.sha) + tag(runtime))).toBe('ready');
  expect(readWorkflow('phone-update.yml').text('jobs', 'alert', 'steps', 1, 'env', 'RESULTS')).toContain(
    "needs.export.outputs.status == 'none'",
  );
});

function channel(name: string) {
  return {
    name,
    isPaused: false,
    isProtected: name === 'production',
    updateBranches: [{ name, id: name }],
    branchMapping: JSON.stringify({ version: 0, data: [{ branchId: name, branchMappingLogic: 'true' }] }),
  };
}

test('a renamed Expo project, a shared branch or a channel rollout stops publication', () => {
  const info = `fullName  @werk-flow/werkflow\nID        ${projectId}\n`;
  const staging = channel('staging');
  const production = channel('production');
  const channels = { currentPage: [staging, production] };
  checkExpoDestination(info, channels);
  checkExpoDestination(info, { currentPage: [staging] });
  for (const field of ['werk-flow', 'werkflow', projectId])
    expect(() => checkExpoDestination(info.replace(field, 'other'), channels)).toThrow('owner, slug');
  for (const currentPage of [
    [],
    [production],
    [{ ...staging, isPaused: true }],
    [{ ...staging, updateBranches: production.updateBranches }],
    [staging, { ...production, branchMapping: staging.branchMapping }],
    [staging, { ...production, isProtected: false }],
    [{ ...staging, updateBranches: [...staging.updateBranches, ...production.updateBranches] }],
  ])
    expect(() => checkExpoDestination(info, { currentPage })).toThrow();
});

const latest = {
  group: '11111111-1111-4111-8111-111111111111',
  branch: 'staging',
  platforms: 'android',
  runtimeVersion: runtime,
  isRollBackToEmbedded: false,
  message: `"staging ${'c'.repeat(40)} ${digest}" (yesterday by github-staging)`,
};
const previous = {
  ...latest,
  group: '22222222-2222-4222-8222-222222222222',
  message: latest.message.replace(digest, 'e'.repeat(64)),
};
const history = (...currentPage: (typeof latest)[]) => ({ name: 'staging', currentPage });
const undo = { ...input, rollback: { group: latest.group, runtime } };

test('while staging is paused only undo may publish, still on its own branch', () => {
  const info = `fullName  @werk-flow/werkflow\nID        ${projectId}\n`;
  const paused = { ...channel('staging'), isPaused: true };
  checkExpoDestination(info, { currentPage: [paused] }, undo.rollback);
  const redirected = { ...paused, branchMapping: channel('production').branchMapping };
  expect(() => checkExpoDestination(info, { currentPage: [redirected] }, undo.rollback)).toThrow();
});

test('first and changed bundles publish the export to staging, identical bytes on another commit do not', () => {
  for (const list of [history(), history(previous), history({ ...latest, isRollBackToEmbedded: true })])
    expect(updateCommand(input, runtime, digest, list)).toEqual([
      'update',
      '--branch',
      'staging',
      '--environment',
      'preview',
      '--input-dir',
      'dist',
      '--skip-bundler',
      '--message',
      `staging ${input.sha} ${digest}`,
      '--platform=android',
      '--non-interactive',
    ]);
  expect(updateCommand(input, runtime, digest, history(latest, previous))).toBeNull();
});

test('undo targets the previous group of that staging runtime, or embedded code on its first update', () => {
  const command = updateCommand(undo, runtime, digest, history(latest, previous));
  expect(command?.slice(0, 5)).toEqual([
    'update:republish',
    '--group',
    previous.group,
    '--destination-branch',
    'staging',
  ]);
  expect(command).toContain(`staging ${'c'.repeat(40)} ${'e'.repeat(64)} withdrawn ${digest}`);
  expect(updateCommand(undo, runtime, digest, history(latest))?.slice(0, 5)).toEqual([
    'update:roll-back-to-embedded',
    '--branch',
    'staging',
    '--runtime-version',
    runtime,
  ]);
  for (const list of [
    history(previous, latest),
    history(),
    history(latest, { ...previous, branch: 'production' }),
    history(latest, { ...previous, runtimeVersion: input.sha }),
    history(latest, { ...previous, platforms: 'ios' }),
    history(latest, { ...previous, message: 'unknown' }),
  ])
    expect(() => updateCommand(undo, runtime, digest, list)).toThrow();
});

test('a web deploy cannot automatically restore a withdrawn bundle after either kind of undo', () => {
  for (const list of [history(latest), history(latest, previous)]) {
    const command = updateCommand(undo, runtime, digest, list);
    if (!command) throw new Error('Expected an undo command.');
    const restored = {
      ...previous,
      message: `"${command[command.indexOf('--message') + 1]}" (now by github-staging)`,
      isRollBackToEmbedded: command[0] === 'update:roll-back-to-embedded',
    };
    const afterUndo = history(restored, latest);
    expect(updateCommand(input, runtime, digest, afterUndo)).toBeNull();
    if (!restored.isRollBackToEmbedded)
      expect(updateCommand(input, runtime, 'e'.repeat(64), afterUndo)).toBeNull();
    expect(updateCommand(input, runtime, 'f'.repeat(64), afterUndo)?.[0]).toBe('update');
  }
});

test('only a staging dispatch after deploy can send its commit to the protected publish job', () => {
  const staging = readWorkflow('staging.yml');
  expect(staging.at('jobs', 'phone')).toMatchObject({
    needs: 'deploy',
    if: "github.event_name == 'workflow_dispatch'",
    strategy: { 'fail-fast': false, matrix: { platform: ['android', 'ios'] } },
    with: { variant: 'staging', sha: '${{ github.sha }}', rollout: 100, platform: '${{ matrix.platform }}' },
    secrets: { EXPO_TOKEN: '${{ secrets.EXPO_TOKEN }}' },
  });
  const update = readWorkflow('phone-update.yml');
  expect(update.at('on', 'workflow_call', 'secrets', 'EXPO_TOKEN', 'required')).toBe(true);
  for (const job of ['export', 'publish']) {
    expect(update.at('jobs', job, 'continue-on-error')).toBe("${{ github.workflow == 'Staging' }}");
    expect(update.at('jobs', job, 'runs-on')).toBe(
      "${{ inputs.platform == 'ios' && 'macos-26' || 'ubuntu-24.04' }}",
    );
  }
  expect(update.at('jobs', 'publish', 'environment')).toBe('phone-staging');
  expect(update.text('jobs', 'publish', 'if')).toContain("github.ref == 'refs/heads/main'");
  expect(update.text('jobs', 'publish', 'if')).toContain("needs.export.outputs.status == 'ready'");
  expect(JSON.stringify(update.at('jobs', 'export'))).not.toContain('secrets.');
  expect(JSON.stringify(update.at('jobs', 'publish')).match(/secrets\./g)).toHaveLength(1);
  expect(update.at('jobs', 'alert', 'needs')).toEqual(['export', 'publish']);
});
