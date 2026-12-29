import { describe, expect, test } from 'bun:test';
import { runGermanModelTrial } from './model-trial.fixture';

function trial(answer: unknown) {
  return runGermanModelTrial(() => ({ germanModel: async () => answer }));
}

describe('German on-device model trial', () => {
  test('the trial asks the local module for a fresh verdict after downloads and Settings changes', async () => {
    const answers = ['missing', 'pending', 'installed', 'unsupported', 'indeterminate'];
    const read = () =>
      runGermanModelTrial((name) => {
        expect(name).toBe('WerkFlowDictation');
        return { germanModel: async () => answers.shift() };
      });
    expect(await read()).toBe('missing');
    expect(await read()).toBe('pending');
    expect(await read()).toBe('installed');
    expect(await read()).toBe('unsupported');
    expect(await read()).toBe('indeterminate');
  });

  test('download receipts and old locale inventories cannot establish availability', async () => {
    for (const status of ['opened_dialog', 'download_scheduled', 'download_success']) {
      expect(await trial(status)).toBe('error');
    }
    expect(
      await trial({
        kind: 'android',
        installedOnDeviceLanguages: ['de-DE'],
        pendingOnDeviceLanguages: [],
        supportedOnDeviceLanguages: [],
      }),
    ).toBe('error');
    expect(
      await trial({ kind: 'dictation', locale: 'de_DE', status: 'installed', installedLocales: ['de_DE'] }),
    ).toBe('error');
    expect(await trial({ kind: 'legacy', locale: 'en-US', supportsOnDeviceRecognition: true })).toBe('error');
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
    expect(await trial('error')).toBe('error');
    expect(await trial('unknown')).toBe('error');
  });
});
