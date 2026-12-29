import { z } from '@werkflow/contracts/zod';

const modelState = z.enum(['installed', 'pending', 'missing', 'unsupported', 'indeterminate', 'error']);

/**
 * Test-only phone trial. Pass Expo's requireNativeModule on a development build, or a
 * scripted bridge in Bun. Only a verdict crosses the bridge. Every call asks again.
 * "missing" requires explicit download support. No verdict grants microphone access.
 */
export async function runGermanModelTrial(
  requireNativeModule: (name: string) => { germanModel: () => Promise<unknown> },
): Promise<z.infer<typeof modelState>> {
  try {
    const native = requireNativeModule('WerkFlowDictation');
    return modelState.parse(await native.germanModel());
  } catch {
    return 'error';
  }
}
