import { Linking } from 'react-native';
import { EMBEDDED_VARIANT } from '@/embedded-variant';
import { APP_VARIANTS } from '@/variant';

/** Opens a page of the web app in the browser, for a step the phone does not have. */
const openOnWeb = (path: string): void =>
  void Linking.openURL(new URL(path, APP_VARIANTS[EMBEDDED_VARIANT].backendUrl).href);

/** The person's own time. */
export const openTimeOnWeb = (): void => openOnWeb('/zeiterfassung');
/** A job by its number, or the jobs where the phone does not know it. */
export const openJobOnWeb = (jobNumber: string | null): void =>
  openOnWeb(jobNumber ? `/auftraege/${encodeURIComponent(jobNumber)}` : '/auftraege');
