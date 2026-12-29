import { z } from '@werkflow/contracts/zod';

const locales = z.array(z.string());
const evidence = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['unsupported', 'indeterminate', 'error']) }),
  z.object({
    kind: z.literal('android'),
    installedOnDeviceLanguages: locales,
    pendingOnDeviceLanguages: locales,
    supportedOnDeviceLanguages: locales,
  }),
  z.object({
    kind: z.literal('dictation'),
    locale: z.string(),
    installedLocales: locales,
    status: z.enum(['unsupported', 'supported', 'downloading', 'installed']),
  }),
  z.object({ kind: z.literal('legacy'), locale: z.string(), supportsOnDeviceRecognition: z.boolean() }),
]);

type ModelState = 'installed' | 'pending' | 'missing' | 'unsupported' | 'indeterminate' | 'error';

function isGerman(tag: string): boolean {
  return tag.replace('_', '-').toLowerCase() === 'de-de';
}

/**
 * Test-only phone trial. Pass Expo's requireNativeModule on a development build, or a
 * scripted bridge in Bun. Keep only the verdict. Every call asks the phone again.
 * "missing" requires explicit download support. No verdict grants microphone access.
 */
export async function runGermanModelTrial(
  requireNativeModule: (name: string) => { germanModel: () => Promise<unknown> },
): Promise<ModelState> {
  try {
    const native = requireNativeModule('WerkFlowDictation');
    const result = evidence.parse(await native.germanModel());
    switch (result.kind) {
      case 'android':
        if (result.installedOnDeviceLanguages.some(isGerman)) return 'installed';
        if (result.pendingOnDeviceLanguages.some(isGerman)) return 'pending';
        return result.supportedOnDeviceLanguages.some(isGerman) ? 'missing' : 'unsupported';
      case 'legacy':
        return isGerman(result.locale) && result.supportsOnDeviceRecognition
          ? 'indeterminate'
          : 'unsupported';
      case 'dictation':
        if (!isGerman(result.locale) || result.status === 'unsupported') return 'unsupported';
        if (result.installedLocales.some(isGerman) !== (result.status === 'installed'))
          return 'indeterminate';
        if (result.status === 'installed') return 'installed';
        return result.status === 'downloading' ? 'pending' : 'missing';
      case 'indeterminate':
      case 'unsupported':
      case 'error':
        return result.kind;
    }
  } catch {
    return 'error';
  }
}
