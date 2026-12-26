import { z } from '@werkflow/contracts/zod';

// Without APP_BUILD_NUMBER, Expo supplies both defaults at prebuild, absent from Constants.expoConfig.
export const appVersionSchema = z.object({
  version: z.string(),
  android: z.object({ versionCode: z.number().default(1) }),
  ios: z.object({ buildNumber: z.string().default('1') }),
});
