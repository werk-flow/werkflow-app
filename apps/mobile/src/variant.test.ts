import { describe, expect, test } from 'bun:test';
import appConfig, { allowCleartextForTest } from '../app.config';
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
    expect(development.backendUrl).toBe(staging.backendUrl);
    expect(staging.backendUrl).not.toBe(production.backendUrl);
    expect(new Set(Object.values(APP_VARIANTS).map((variant) => variant.applicationId)).size).toBe(4);
  });

  test('only the test app talks to the stand-in, and only it may talk without TLS', () => {
    for (const [name, { backendUrl, supabaseUrl }] of Object.entries(APP_VARIANTS))
      for (const url of [backendUrl, supabaseUrl])
        if (url !== null) expect(new URL(url).protocol, name).toBe(name === 'test' ? 'http:' : 'https:');
    expect(new URL(APP_VARIANTS.test.backendUrl).hostname).toBe('localhost');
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

  test('the native splash switches marks in dark mode', () => {
    const splash = appConfig({ config: {} }).plugins?.find((plugin) => plugin[0] === 'expo-splash-screen');
    expect(splash).toMatchObject([
      'expo-splash-screen',
      { image: './assets/launch/splash.png', dark: { image: './assets/launch/splash-dark.png' } },
    ]);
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

  test('a build without its Supabase key fails with the place to enter it; reading its config does not', async () => {
    const before = process.env.APP_VARIANT;
    const manifest = {
      manifest: {
        $: { 'xmlns:android': '' },
        queries: [],
        application: [{ $: { 'android:name': '.MainApplication' } }],
      },
    };
    const built = async (variant: AppVariant) => {
      process.env.APP_VARIANT = variant;
      const { mods, ...config } = appConfig({ config: {} });
      const mod = mods?.android?.manifest;
      if (!mod) throw new Error('No native step checks the key.');
      const modRequest = { projectRoot: '', platformProjectRoot: '', modName: 'manifest', introspect: false };
      return mod({
        ...config,
        name: '',
        slug: '',
        modRawConfig: { name: '', slug: '' },
        modResults: structuredClone(manifest),
        modRequest: { ...modRequest, platform: 'android' },
      });
    };
    try {
      for (const variant of ['development', 'staging', 'production'] as const) {
        expect(() => supabaseOf(variant)).toThrow('apps/mobile/src/variant.ts');
        await expect(built(variant)).rejects.toThrow(`The ${variant} app cannot sign anyone in`);
      }
      expect(JSON.stringify((await built('test')).modResults)).toContain(
        '"android:usesCleartextTraffic":"true"',
      );
    } finally {
      if (before === undefined) delete process.env.APP_VARIANT;
      else process.env.APP_VARIANT = before;
    }
  });
});
