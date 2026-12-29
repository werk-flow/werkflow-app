import { describe, expect, test } from 'bun:test';
import { FIELD_SYNC_ME_PATH } from '@werkflow/contracts/me';
import { FIELD_SYNC_OPERATIONS_PATH } from '@werkflow/contracts/operations';
import { FIELD_SYNC_TODAY_PATH } from '@werkflow/contracts/today';
import { withStaticPlugin, type AndroidConfig, type ExportedConfig } from 'expo/config-plugins';
import appConfig, { allowCleartextForTest } from '../app.config';
import { ALLOWED_IOS_USAGE_DESCRIPTIONS, iosUsageDescriptions, permissionProblems } from '../e2e/permissions';
import { APP_VARIANTS, appVariantNamed, supabaseOf, type AppVariant } from './variant';

describe('app variants', () => {
  test('an unset APP_VARIANT builds the development app, a misspelled one fails the build', () => {
    expect(appVariantNamed(undefined)).toBe('development');
    expect(appVariantNamed('')).toBe('development');
    expect(appVariantNamed('staging')).toBe('staging');
    expect(() => appVariantNamed('prod')).toThrow('APP_VARIANT "prod"');
  });

  test('only the production app talks to PROD, and each variant installs under its own id', () => {
    const { development, staging, production } = APP_VARIANTS;
    expect(production.applicationId).toBe('app.werkflow.mobile');
    expect(production.backendUrl).toBe('https://app.werk-flow.app');
    expect(staging.applicationId).toBe('app.werkflow.mobile.staging');
    expect(development.backendUrl).toBe(staging.webUrl);
    expect(staging.backendUrl).not.toBe(production.backendUrl);
    expect(new Set(Object.values(APP_VARIANTS).map((variant) => variant.applicationId)).size).toBe(4);
  });

  test('the version is one the server can compare, and both phones carry the same build number', () => {
    const { version, android, ios } = configWith('APP_BUILD_NUMBER', '17');
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(android?.versionCode).toBeGreaterThan(0);
    expect(ios?.buildNumber).toBe(String(android?.versionCode));
  });

  test('staging sends every field request through the phone firewall and opens web links on browser staging', () => {
    const { backendUrl, webUrl } = APP_VARIANTS.staging;
    expect(backendUrl).toBe('https://werkflow-staging-app.vercel.app');
    expect(webUrl).toBe('https://werkflow-app-git-main-werkflows-projects.vercel.app');
    for (const path of [FIELD_SYNC_ME_PATH, FIELD_SYNC_TODAY_PATH, FIELD_SYNC_OPERATIONS_PATH])
      expect(new URL(path, backendUrl).href).toStartWith(`${backendUrl}/api/field-sync/v1/`);
  });

  test('only the test app talks to the stand-in, and only it may talk without TLS', () => {
    for (const [name, { backendUrl, webUrl, supabaseUrl }] of Object.entries(APP_VARIANTS)) {
      if (name !== 'staging') expect(backendUrl).toBe(webUrl);
      for (const url of [backendUrl, supabaseUrl])
        expect(new URL(url).protocol, name).toBe(name === 'test' ? 'http:' : 'https:');
    }
    expect(new URL(APP_VARIANTS.test.backendUrl).hostname).toBe('localhost');
  });

  test('each variant has its own update channel and only the test app checks the stand-in at startup', () => {
    for (const variant of Object.keys(APP_VARIANTS)) {
      const { updates, runtimeVersion } = configWith('APP_VARIANT', variant);
      expect(runtimeVersion, variant).toEqual({ policy: 'fingerprint' });
      expect(updates, variant).toEqual({
        enabled: variant !== 'development',
        ...(variant === 'staging' || variant === 'production'
          ? { url: 'https://u.expo.dev/bf08a3e9-a3ef-4ce4-bb22-8f9573a9cb79' }
          : {}),
        ...(variant === 'test' ? { url: APP_VARIANTS.test.backendUrl } : {}),
        requestHeaders: { 'expo-channel-name': variant },
      });
    }
  });

  test('each build selects its own launcher art in colour and under an Android tint', () => {
    const before = process.env.APP_VARIANT;
    try {
      for (const variant of Object.keys(APP_VARIANTS)) {
        process.env.APP_VARIANT = variant;
        const config = appConfig({ config: {} });
        const path = `./assets/launch/${variant}`;
        expect(config.icon).toBe(`${path}.png`);
        expect(config.android?.adaptiveIcon).toMatchObject({
          foregroundImage: `${path}-foreground.png`,
          monochromeImage: `${path}-monochrome.png`,
        });
      }
    } finally {
      if (before === undefined) delete process.env.APP_VARIANT;
      else process.env.APP_VARIANT = before;
    }
  });

  test('the generated list of routes, which never takes the start screen down, is not in the app', () => {
    expect(appConfig({ config: {} }).plugins).toContainEqual(['expo-router', { sitemap: false }]);
  });

  test('a build on the manifest of the test app takes its permission to talk without TLS away', () => {
    for (const variant of ['development', 'staging', 'production'] as const) {
      const application = { $: { 'android:name': '.MainApplication' } };
      allowCleartextForTest(application, 'test');
      expect(application.$).toHaveProperty(['android:usesCleartextTraffic'], 'true');
      allowCleartextForTest(application, variant);
      expect(application, variant).toEqual({ $: { 'android:name': '.MainApplication' } });
      expect(Object.keys(application.$), variant).toEqual(['android:name']);
    }
  });

  test('each build has public sign-in settings and only development and staging share a project', async () => {
    const staging = supabaseOf('staging');
    expect(supabaseOf('development')).toEqual(staging);
    expect(supabaseOf('production').url).not.toBe(staging.url);
    expect(supabaseOf('production').publishableKey).not.toBe(staging.publishableKey);
    for (const variant of ['development', 'staging', 'production'] as const) {
      expect(supabaseOf(variant).publishableKey).toMatch(/^sb_publishable_.+$/);
      expect(JSON.stringify(await buildManifest(variant))).not.toContain('usesCleartextTraffic');
    }
    expect(JSON.stringify(await buildManifest('test'))).toContain('"android:usesCleartextTraffic":"true"');
  });

  test('the camera and microphone are optional, even if an earlier prebuild required them', async () => {
    const other = {
      $: { 'android:name': 'android.hardware.bluetooth', 'android:required': 'true' },
    } as const;
    const names = [
      'android.hardware.camera',
      'android.hardware.camera.any',
      'android.hardware.camera.autofocus',
      'android.hardware.camera.flash',
      'android.hardware.microphone',
    ];
    const first = await buildManifest('test');
    const second = structuredClone(first);
    second.manifest['uses-feature'] = [
      other,
      ...names.map((name) => ({ $: { 'android:name': name, 'android:required': 'true' } }) as const),
    ];
    const rebuilt = await buildManifest('test', second);
    expect(rebuilt.manifest['uses-feature']).toContainEqual(other);
    for (const [pass, result] of [first, rebuilt].entries()) {
      const features = result.manifest['uses-feature'];
      for (const name of names) {
        expect(
          features?.filter((feature) => feature.$['android:name'] === name),
          `prebuild ${pass + 1}: ${name}`,
        ).toEqual([{ $: { 'android:name': name, 'android:required': 'false' } }]);
      }
    }
  });

  test('the picker leaves dictation unblocked and Android can find speech services without querying a vendor', async () => {
    const first = await buildManifest('test');
    const previous = structuredClone(first);
    previous.manifest['uses-permission'] = [
      { $: { 'android:name': 'android.permission.RECORD_AUDIO', 'tools:node': 'remove' } },
    ];
    const rebuilt = await buildManifest('test', previous);
    for (const { manifest } of [first, rebuilt]) {
      expect(manifest['uses-permission']).toEqual([
        { $: { 'android:name': 'android.permission.RECORD_AUDIO' } },
      ]);
      expect(manifest.queries).toEqual([
        { intent: [{ action: [{ $: { 'android:name': 'android.speech.RecognitionService' } }] }] },
      ]);
    }
  });

  test('iOS explains the camera and on-device dictation in German without library access', async () => {
    const config = permissionPlugins('test');
    const mod = config.mods?.ios?.infoPlist;
    if (!mod) throw new Error('No Info.plist step.');
    const { modResults } = await mod({
      ...config,
      modRawConfig: config,
      modResults: { ...config.ios?.infoPlist },
      modRequest: {
        projectRoot: '',
        platformProjectRoot: '',
        modName: 'infoPlist',
        introspect: false,
        platform: 'ios',
      },
    });
    expect(modResults).toEqual({
      NSCameraUsageDescription:
        'WerkFlow nutzt die Kamera, damit du Fotos für deine Arbeitsnachweise aufnehmen kannst.',
      NSMicrophoneUsageDescription:
        'WerkFlow nutzt das Mikrofon, damit du Texte direkt auf diesem Gerät diktieren kannst.',
      NSSpeechRecognitionUsageDescription: 'WerkFlow wandelt dein Diktat direkt auf diesem Gerät in Text um.',
    });
    expect(permissionProblems(iosUsageDescriptions(modResults), ALLOWED_IOS_USAGE_DESCRIPTIONS)).toEqual([]);
  });

  test('an unset APP_BUILD_NUMBER leaves both native build numbers to Expo', () => {
    const { android, ios } = configWith('APP_BUILD_NUMBER', undefined);
    expect(android).not.toHaveProperty('versionCode');
    expect(ios).not.toHaveProperty('buildNumber');
  });

  test('APP_BUILD_NUMBER sets an Android integer and an iOS string, including both limits', () => {
    for (const number of [1, 42, 2_100_000_000]) {
      const { android, ios } = configWith('APP_BUILD_NUMBER', String(number));
      expect(android?.versionCode).toBe(number);
      expect(ios?.buildNumber).toBe(String(number));
    }
  });

  test('an invalid APP_BUILD_NUMBER stops configuration', () => {
    for (const value of ['', '0', '-1', '+1', '1.5', '1e3', '0x10', ' 5', '1a', '2100000001']) {
      expect(() => configWith('APP_BUILD_NUMBER', value), value).toThrow('APP_BUILD_NUMBER');
    }
  });
});

function permissionPlugins(variant: AppVariant): ExportedConfig {
  let config = configWith('APP_VARIANT', variant);
  config._internal = { projectRoot: import.meta.dir };
  for (const plugin of config.plugins ?? []) {
    if (
      Array.isArray(plugin) &&
      plugin.length === 2 &&
      ['expo-image-picker', 'expo-speech-recognition'].includes(plugin[0])
    )
      config = withStaticPlugin(config, { plugin });
  }
  return config;
}

async function buildManifest(
  variant: AppVariant,
  modResults: AndroidConfig.Manifest.AndroidManifest = {
    manifest: {
      $: { 'xmlns:android': '' },
      queries: [],
      application: [{ $: { 'android:name': '.MainApplication' } }],
    },
  },
) {
  const config = permissionPlugins(variant);
  const mod = config.mods?.android?.manifest;
  if (!mod) throw new Error('No Android manifest step.');
  const result = await mod({
    ...config,
    modRawConfig: config,
    modResults,
    modRequest: {
      projectRoot: '',
      platformProjectRoot: '',
      modName: 'manifest',
      introspect: false,
      platform: 'android',
    },
  });
  return result.modResults;
}

function configWith(key: 'APP_VARIANT' | 'APP_BUILD_NUMBER', value: string | undefined) {
  const before = process.env[key];
  try {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    return appConfig({ config: {} });
  } finally {
    if (before === undefined) delete process.env[key];
    else process.env[key] = before;
  }
}
