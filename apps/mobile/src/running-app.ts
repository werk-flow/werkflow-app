import Constants from 'expo-constants';
import { Platform } from 'react-native';
import type { RunningApp } from '@/api/field-sync-client';
import { appVersionSchema } from './app-version';

const { version, android, ios } = appVersionSchema.parse(Constants.expoConfig);

/** The app that runs now, as it names itself to the server. */
export const RUNNING_APP: RunningApp =
  Platform.OS === 'ios'
    ? { platform: 'ios', version, build: ios.buildNumber }
    : { platform: 'android', version, build: String(android.versionCode) };
