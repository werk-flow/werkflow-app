import { Linking } from 'react-native';
import { WEB_OPEN_FAILED } from '@/clock-messages';
import { EMBEDDED_VARIANT } from '@/embedded-variant';
import { STORE_OPEN_FAILED } from '@/messages';
import { APP_VARIANTS } from '@/variant';

/** Leaves the app for `url`. Answers `failed` when the phone opens nothing. */
async function open(url: string, failed: string): Promise<string | null> {
  try {
    await Linking.openURL(url);
    return null;
  } catch {
    return failed;
  }
}

/** Opens the person's own time in the browser, for a step the phone does not have. */
export const openTimeOnWeb = (): Promise<string | null> =>
  open(new URL('/zeiterfassung', APP_VARIANTS[EMBEDDED_VARIANT].webUrl).href, WEB_OPEN_FAILED);

/** Opens the app's page in the phone's store. */
export const openStorePage = (page: string): Promise<string | null> => open(page, STORE_OPEN_FAILED);
