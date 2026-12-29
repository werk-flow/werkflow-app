import { describe, expect, test } from 'bun:test';
import { runGermanModelTrial } from './model-trial.fixture';

function trial(evidence: unknown) {
  return runGermanModelTrial(() => ({ germanModel: async () => evidence }));
}

const android = {
  kind: 'android',
  installedOnDeviceLanguages: ['en-US'],
  pendingOnDeviceLanguages: Array<string>(),
  supportedOnDeviceLanguages: Array<string>(),
};

describe('German on-device model trial', () => {
  test('the trial asks the local module and accepts an unsupported platform or service', async () => {
    const state = await runGermanModelTrial((name) => {
      expect(name).toBe('WerkFlowDictation');
      return { germanModel: async () => ({ kind: 'unsupported' }) };
    });
    expect(state).toBe('unsupported');
  });

  test('online or combined locales never offer a download or establish installation', async () => {
    expect(await trial({ ...android, onlineLanguages: ['de-DE'], locales: ['de-DE'] })).toBe('unsupported');
    expect(await trial({ locales: ['de-DE'], installedLocales: ['de-DE'] })).toBe('error');
  });

  test('only the exact German locale qualifies, independent of case and locale separator', async () => {
    for (const tag of ['de', 'de-AT', 'de-CH', 'de-DE-x-test', 'en-DE']) {
      expect(await trial({ ...android, installedOnDeviceLanguages: [tag] })).toBe('unsupported');
    }
    expect(await trial({ ...android, installedOnDeviceLanguages: ['en-US', 'DE_de'] })).toBe('installed');
  });

  test('after a download or Settings change only a fresh inventory can say installed', async () => {
    const supported = { ...android, supportedOnDeviceLanguages: ['de-DE'] };
    let inventory = supported;
    const read = () => runGermanModelTrial(() => ({ germanModel: async () => inventory }));
    expect(await read()).toBe('missing');
    inventory = { ...supported, pendingOnDeviceLanguages: ['de-DE'] };
    expect(await read()).toBe('pending');
    inventory = { ...supported, installedOnDeviceLanguages: ['de-DE'] };
    expect(await read()).toBe('installed');
    inventory = android;
    expect(await read()).toBe('unsupported');
  });

  test('neither a download notification nor a malformed inventory proves anything', async () => {
    for (const status of ['opened_dialog', 'download_scheduled', 'download_success']) {
      expect(await trial({ status })).toBe('error');
    }
    expect(await trial({ ...android, installedOnDeviceLanguages: 'de-DE' })).toBe('error');
  });

  test('older iOS checks the actual recognizer locale and can never confirm an installation', async () => {
    const legacy = { kind: 'legacy', locale: 'de_DE', supportsOnDeviceRecognition: true };
    expect(await trial(legacy)).toBe('indeterminate');
    expect(await trial({ ...legacy, locale: 'en-US' })).toBe('unsupported');
    expect(await trial({ ...legacy, supportsOnDeviceRecognition: false })).toBe('unsupported');
  });

  test('iOS 26 needs German in the installed locales and installed assets for that transcriber', async () => {
    const apple = { kind: 'dictation', locale: 'de_DE', status: 'supported', installedLocales: ['en_US'] };
    expect(await trial(apple)).toBe('missing');
    expect(await trial({ ...apple, status: 'downloading' })).toBe('pending');
    expect(await trial({ ...apple, status: 'unsupported' })).toBe('unsupported');
    const installed = { ...apple, status: 'installed', installedLocales: ['de_DE'] };
    expect(await trial(installed)).toBe('installed');
    expect(await trial({ ...installed, locale: 'de_AT' })).toBe('unsupported');
    expect(await trial({ ...installed, installedLocales: ['de_CH'] })).toBe('indeterminate');
    expect(await trial({ ...installed, status: 'supported' })).toBe('indeterminate');
  });

  test('a missing bridge, a failed read or a new native result fails closed without error details', async () => {
    expect(
      await runGermanModelTrial(() => {
        throw new Error('module unavailable');
      }),
    ).toBe('error');
    expect(
      await runGermanModelTrial(() => ({
        germanModel: async () => {
          throw new Error('service failed');
        },
      })),
    ).toBe('error');
    expect(await trial({ kind: 'indeterminate' })).toBe('indeterminate');
    expect(await trial({ kind: 'error' })).toBe('error');
    expect(await trial({ kind: 'new', installed: true })).toBe('error');
  });
});
