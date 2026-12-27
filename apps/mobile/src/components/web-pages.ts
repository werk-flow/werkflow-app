import { Linking } from 'react-native';
import { WEB_OPEN_FAILED } from '@/clock-messages';
import { EMBEDDED_VARIANT } from '@/embedded-variant';
import { APP_VARIANTS } from '@/variant';

/** Opens the person's own time in the browser, for a step the phone does not have. */
export async function openTimeOnWeb(): Promise<string | null> {
  try {
    await Linking.openURL(new URL('/zeiterfassung', APP_VARIANTS[EMBEDDED_VARIANT].backendUrl).href);
    return null;
  } catch {
    return WEB_OPEN_FAILED;
  }
}
