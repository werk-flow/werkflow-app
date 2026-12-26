import { Linking } from 'react-native';
import { EMBEDDED_VARIANT } from '@/embedded-variant';
import { APP_VARIANTS } from '@/variant';

/** Opens the person's own time in the browser, for a step the phone does not have. */
export const openTimeOnWeb = (): void =>
  void Linking.openURL(new URL('/zeiterfassung', APP_VARIANTS[EMBEDDED_VARIANT].backendUrl).href);
