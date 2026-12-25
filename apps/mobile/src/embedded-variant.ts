import { z } from '@werkflow/contracts/zod';
import Constants from 'expo-constants';
import { appVariantNamed } from '@/variant';

// app.config.ts writes the variant into the app's embedded configuration.
const embeddedSchema = z.object({ variant: z.string() });

/** The variant this app was built as. */
export const EMBEDDED_VARIANT = appVariantNamed(embeddedSchema.parse(Constants.expoConfig?.extra).variant);
