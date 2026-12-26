import { z } from '@werkflow/contracts/zod';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import type { RunningApp } from '@/api/field-sync-client';

// app.config.ts writes them into the app and into its native build alike.
const { version, android, ios } = z
  .object({
    version: z.string(),
    android: z.object({ versionCode: z.number() }),
    ios: z.object({ buildNumber: z.string() }),
  })
  .parse(Constants.expoConfig);

/** The app that runs now, as it names itself to the server. */
export const RUNNING_APP: RunningApp =
  Platform.OS === 'ios'
    ? { platform: 'ios', version, build: ios.buildNumber }
    : { platform: 'android', version, build: String(android.versionCode) };
