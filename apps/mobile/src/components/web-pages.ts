import { Linking } from 'react-native';
import { PAGE_OPEN_FAILED, WEB_OPEN_FAILED } from '@/clock-messages';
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
/** Opens a page of the web app in the browser, for a step the phone does not have. */
const openOnWeb = (path: string, failed: string): Promise<string | null> =>
  open(new URL(path, APP_VARIANTS[EMBEDDED_VARIANT].webUrl).href, failed);

/** The person's own time. */
export const openTimeOnWeb = (): Promise<string | null> => openOnWeb('/zeiterfassung', WEB_OPEN_FAILED);
/** The Verlauf, where the person answers the office's question about a Zeitkorrektur. */
export const openCorrectionsOnWeb = (): Promise<string | null> =>
  openOnWeb('/zeiterfassung?tab=history', WEB_OPEN_FAILED);
/** A job by its number, or the jobs where the phone does not know it. */
export const openJobOnWeb = (jobNumber: string | null): Promise<string | null> =>
  openOnWeb(jobNumber ? `/auftraege/${encodeURIComponent(jobNumber)}` : '/auftraege', PAGE_OPEN_FAILED);

/** Opens the app's page in the phone's store. */
export const openStorePage = (page: string): Promise<string | null> => open(page, STORE_OPEN_FAILED);
