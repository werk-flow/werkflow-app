// GitHub runs export without credentials, then prepare and publish on a fresh runner.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { fingerprintProblems, parseFingerprint } from '../../lib/mobile/fingerprint-diff';
import { PLATFORMS, type Platform } from '../../lib/mobile/native-change';
import { at } from '../../lib/mobile/native-change-label';
import { isJsonRecord } from '../../lib/supabase/json';

const projectId = 'bf08a3e9-a3ef-4ce4-bb22-8f9573a9cb79';
const fullName = '@werk-flow/werkflow';
const runtimeSchema = z.string().regex(/^[a-f0-9]{40}$/);
const app = 'apps/mobile';

/** @internal Neither the CLI arguments nor the checked-out revision may override the dispatch. */
export function stagingRequest(env: Record<string, string | undefined>, head: string) {
  const { APP_VARIANT, COMMIT, GITHUB_SHA, PLATFORM, ROLLOUT, UNDO, STORE_RUNTIME } = env;
  if (APP_VARIANT !== 'staging' || ROLLOUT !== '100') throw new Error('Only staging at 100% is supported.');
  if (COMMIT !== GITHUB_SHA || COMMIT !== head)
    throw new Error('The checkout must be the dispatched commit.');
  const platform = z.enum(PLATFORMS).parse(PLATFORM);
  const rollback = UNDO ? { group: z.guid().parse(UNDO), runtime: runtimeSchema.parse(STORE_RUNTIME) } : null;
  return { platform, sha: COMMIT, rollback };
}
type Request = ReturnType<typeof stagingRequest>;

/** @internal Check the public config that travels with the bundle, also on the publishing runner. */
export function checkStagingConfig(config: unknown) {
  if (
    !isJsonRecord(config) ||
    at(config, 'extra', 'variant') !== 'staging' ||
    at(config, 'updates', 'requestHeaders', 'expo-channel-name') !== 'staging'
  )
    throw new Error('Expected the staging variant and staging channel.');
  if (
    at(config, 'updates', 'enabled') !== true ||
    at(config, 'updates', 'url') !== `https://u.expo.dev/${projectId}` ||
    at(config, 'extra', 'eas', 'projectId') !== projectId ||
    config.owner !== 'werk-flow' ||
    config.slug !== 'werkflow'
  )
    throw new Error(`Expected Expo project ${fullName} and its update URL.`);
  if (
    at(config, 'android', 'package') !== 'app.werkflow.mobile.staging' ||
    at(config, 'ios', 'bundleIdentifier') !== 'app.werkflow.mobile.staging' ||
    at(config, 'runtimeVersion', 'policy') !== 'fingerprint' ||
    at(config, 'ios', 'runtimeVersion') !== undefined ||
    at(config, 'android', 'runtimeVersion') !== undefined
  )
    throw new Error('Expected staging application ids and the fingerprint runtime on both platforms.');
  return config;
}

/** @internal Only an annotated tag that points at a commit records a store runtime. */
export function matchesStoreBuild(platform: Platform, runtime: string, tag: string, annotation: string) {
  if (!new RegExp(`^phone/${platform}/staging/[1-9][0-9]{0,9}$`).test(tag)) return false;
  const lines = annotation.trim().split('\n');
  const field = (name: string, value: string) => {
    const matches = lines.filter((line) => line.startsWith(`${name}=`));
    return matches.length === 1 && matches[0] === `${name}=${value}`;
  };
  return field('variant', 'staging') && field('channel', 'staging') && field('runtime', runtime);
}

function storeTags(platform: Platform) {
  return execFileSync(
    'git',
    [
      'for-each-ref',
      '--format=%(refname:strip=2)%00%(*objecttype)%00%(contents)%00',
      `refs/tags/phone/${platform}/staging/`,
    ],
    { encoding: 'utf8' },
  );
}

/** @internal Before the first store build no phone can miss an update, so `none` raises no alert. */
export function buildStatus(platform: Platform, runtime: string, tags: string) {
  if (tags === '') return 'none';
  const records = tags.split('\0');
  for (let i = 0; i < records.length; i += 3) {
    if (
      records[i + 1] === 'commit' &&
      matchesStoreBuild(platform, runtime, records[i]?.trim() ?? '', records[i + 2] ?? '')
    )
      return 'ready';
  }
  return 'missing';
}

/** @internal A channel can be redirected or split across branches on Expo independently of Git. */
export function checkExpoDestination(info: string, channels: unknown, rollback: Request['rollback'] = null) {
  const fields = info.trim().split(/\s+/);
  if (fields.join(' ') !== `fullName ${fullName} ID ${projectId}`)
    throw new Error(`Expo owner, slug or project id does not match ${fullName} (${projectId}).`);
  const page = z
    .array(
      z.object({
        name: z.string(),
        isPaused: z.boolean(),
        isProtected: z.boolean(),
        branchMapping: z.string(),
        updateBranches: z.array(z.object({ id: z.string().min(1), name: z.string() })),
      }),
    )
    .max(2)
    .parse(at(channels, 'currentPage'));
  const staging = page.find((channel) => channel.name === 'staging');
  if (!staging || (staging.isPaused && !rollback))
    throw new Error('Create or resume the staging channel in Expo.');
  for (const channel of page) {
    const [branch] = channel.updateBranches;
    if (
      !branch ||
      channel.updateBranches.length !== 1 ||
      branch.name !== channel.name ||
      (channel !== staging &&
        (channel.name !== 'production' ||
          !channel.isProtected ||
          branch.id === staging.updateBranches[0]?.id))
    )
      throw new Error('Expected separate staging and protected production branches.');
    const mapping: unknown = JSON.parse(channel.branchMapping);
    const rules = at(mapping, 'data');
    if (
      at(mapping, 'version') !== 0 ||
      !Array.isArray(rules) ||
      rules.length !== 1 ||
      at(rules[0], 'branchMappingLogic') !== 'true' ||
      at(rules[0], 'branchId') !== branch.id
    )
      throw new Error('Expected each channel to point only to its own branch.');
  }
}

const historySchema = z.object({
  name: z.literal('staging'),
  currentPage: z.array(
    z.object({
      branch: z.literal('staging'),
      group: z.guid(),
      runtimeVersion: runtimeSchema,
      platforms: z.enum(PLATFORMS),
      message: z.string(),
      isRollBackToEmbedded: z.boolean(),
    }),
  ),
});

/** @internal EAS lists the latest group first and quotes its message before the time and actor. */
export function updateCommand(input: Request, runtime: string, digest: string, history: unknown) {
  const { platform, sha, rollback } = input;
  const { currentPage } = historySchema.parse(history);
  for (const group of currentPage)
    if (group.runtimeVersion !== runtime || group.platforms !== platform)
      throw new Error('Unexpected runtime or platform in staging history.');
  const [latest, previous] = currentPage;
  const options = [`--platform=${platform}`, '--non-interactive'];
  const recorded = /^"(staging [a-f0-9]{40} ([a-f0-9]{64})|embedded)(?: withdrawn ([a-f0-9]{64}))?" /;
  const current = latest && recorded.exec(latest.message);
  if (rollback) {
    if (latest?.group !== rollback.group || rollback.runtime !== runtime)
      throw new Error('Can only undo the latest staging group for this runtime and platform.');
    // Keep a web-only deploy from immediately putting the withdrawn update back.
    const withdrawn = current?.[2] ? ` withdrawn ${current[2]}` : '';
    if (!previous || previous.isRollBackToEmbedded)
      return [
        'update:roll-back-to-embedded',
        '--branch',
        'staging',
        '--runtime-version',
        runtime,
        '--message',
        `embedded${withdrawn}`,
        ...options,
      ];
    const message = recorded.exec(previous.message)?.[1];
    if (!message || message === 'embedded')
      throw new Error('The previous group is not a recorded staging export.');
    return [
      'update:republish',
      '--group',
      previous.group,
      '--destination-branch',
      'staging',
      '--message',
      message + withdrawn,
      ...options,
    ];
  }
  if (current?.[3] === digest || (!latest?.isRollBackToEmbedded && current?.[2] === digest)) return null;
  return [
    'update',
    '--branch',
    'staging',
    '--environment',
    'preview',
    '--input-dir',
    'dist',
    '--skip-bundler',
    '--message',
    `staging ${sha} ${digest}`,
    ...options,
  ];
}

function summary(message: string) {
  console.info(message);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + '\n');
}

function output(values: string) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, values + '\n');
}

function expo(tool: string, ...args: string[]) {
  return execFileSync(`../../node_modules/.bin/${tool}`, args, {
    cwd: app,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, NODE_ENV: 'production' },
  });
}

function resolveRuntime(platform: Platform) {
  const resolved: unknown = JSON.parse(
    expo('expo-updates', 'runtimeversion:resolve', '--platform', platform),
  );
  const hash = runtimeSchema.parse(at(resolved, 'runtimeVersion'));
  const fingerprint = parseFingerprint(JSON.stringify({ hash, sources: at(resolved, 'fingerprintSources') }));
  const problems = fingerprintProblems(fingerprint, platform, true);
  if (problems.length) throw new Error(problems.join('\n'));
  return hash;
}

function readExport(platform: Platform) {
  const read = (file: string) => readFileSync(`${app}/dist/${file}`);
  const metadata: unknown = JSON.parse(read('metadata.json').toString());
  const path = z
    .string()
    .regex(/^(?:[\w.-]+\/)*[\w.-]+$/)
    .refine((file) => !file.includes('..'));
  const files = z
    .object({ bundle: path, assets: z.array(z.object({ path })) })
    .parse(at(metadata, 'fileMetadata', platform));
  const hash = createHash('sha256');
  let bytes = 0;
  for (const name of new Set([files.bundle, ...files.assets.map((asset) => asset.path)].sort())) {
    const data = read(name);
    bytes += data.length;
    hash.update(name).update('\0').update(createHash('sha256').update(data).digest());
  }
  return { bytes, digest: hash.digest('hex') };
}

function exportUpdate({ platform, sha, rollback }: Request) {
  const runtime = rollback?.runtime ?? resolveRuntime(platform);
  summary(`Staging · phone-staging · channel staging · ${platform} · ${sha} · runtime ${runtime}`);
  const config = expo('expo', 'config', '--type', 'public', '--json');
  checkStagingConfig(JSON.parse(config));
  if (!rollback) expo('expo', 'export', '--platform', platform, '--dump-assetmap', '--output-dir', 'dist');
  else mkdirSync(`${app}/dist`, { recursive: true });
  writeFileSync(`${app}/dist/config.json`, config);
  let digest = '';
  if (!rollback) {
    const bundle = readExport(platform);
    digest = bundle.digest;
    const monthly = (bundle.bytes * 100 * 30) / 1024 ** 3;
    summary(
      `Full download before compression: ${bundle.bytes} bytes × 100 phones × 30 updates/month = ${monthly.toFixed(2)} GiB of 100 GiB/month.`,
    );
  }
  const status = buildStatus(platform, runtime, storeTags(platform));
  if (status !== 'ready') {
    if (rollback) throw new Error('No matching staging store build for rollback.');
    summary('nothing to publish: no store build has this runtime');
    output(`status=${status}`);
    return;
  }
  output(`status=ready\nruntime=${runtime}\ndigest=${digest}`);
}

function prepare({ platform, rollback }: Request, runtime: string) {
  const config = checkStagingConfig(JSON.parse(readFileSync(`${app}/dist/config.json`, 'utf8')));
  if (
    rollback
      ? rollback.runtime !== runtime
      : resolveRuntime(platform) !== runtime || readExport(platform).digest !== process.env.DIGEST
  )
    throw new Error('The staging export changed between jobs.');
  // EAS reads config again with its own environment. Give it only the verified public snapshot.
  renameSync(`${app}/app.config.ts`, `${app}/app.config.ts.disabled`);
  writeFileSync(`${app}/app.json`, JSON.stringify({ expo: { ...config, runtimeVersion: runtime } }), {
    flag: 'wx',
  });
}

function eas(...args: string[]) {
  const result = spawnSync('eas', args, {
    cwd: app,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  });
  if (result.status !== 0)
    throw new Error(`eas ${args[0]} failed. Check the staging robot and project ${fullName}.`);
  return result.stdout;
}

function publish(input: Request, runtime: string) {
  if (
    !process.env.EXPO_TOKEN ||
    process.env.GITHUB_REF !== 'refs/heads/main' ||
    process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch'
  )
    throw new Error('Expected a main dispatch with the staging robot.');
  const actor: unknown = JSON.parse(eas('whoami', '--json', '--non-interactive'));
  if (
    at(actor, 'actor', 'type') !== 'Robot' ||
    at(actor, 'actor', 'displayName') !== 'github-staging (robot)'
  )
    throw new Error('Expected the github-staging Expo robot.');
  summary('eas whoami: github-staging (robot)');
  const json = ['--json', '--non-interactive'];
  checkExpoDestination(eas('project:info'), JSON.parse(eas('channel:list', ...json)), input.rollback);
  const history: unknown = JSON.parse(
    eas(
      'update:list',
      '--branch=staging',
      `--runtime-version=${runtime}`,
      `--platform=${input.platform}`,
      '--limit=2',
      ...json,
    ),
  );
  const command = updateCommand(input, runtime, process.env.DIGEST ?? '', history);
  if (command) {
    const result: unknown = JSON.parse(eas(...command, '--json'));
    const group = z.guid().parse(at(result, '0', 'group'));
    summary(`${command[0]} on staging for ${input.platform} at ${runtime}, group ${group}.`);
  } else summary('nothing to publish: staging already has this bundle or it was withdrawn');
  output('complete=true');
}

if (import.meta.main) {
  const input = stagingRequest(
    process.env,
    execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  );
  const action = process.argv[2];
  if (action === 'export') exportUpdate(input);
  else if (action === 'prepare') prepare(input, runtimeSchema.parse(process.env.RUNTIME));
  else if (action === 'publish') publish(input, runtimeSchema.parse(process.env.RUNTIME));
  else throw new Error('Expected export, prepare or publish.');
}
