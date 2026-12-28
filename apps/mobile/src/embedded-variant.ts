import { applicationId } from 'expo-application';
import { APP_VARIANTS, appVariantNamed } from '@/variant';

// An update supplies its own Expo config. Only the installed app can choose the backend.
const installed = Object.keys(APP_VARIANTS)
  .map(appVariantNamed)
  .find((variant) => APP_VARIANTS[variant].applicationId === applicationId);
if (!installed) throw new Error('Unknown WerkFlow application id.');

/** The variant this app was built as. */
export const EMBEDDED_VARIANT = installed;
