import { nativeApplicationVersion, nativeBuildVersion } from 'expo-application';
import { Platform } from 'react-native';
import type { RunningApp } from '@/api/field-sync-client';

/** An over-the-air update can replace the Expo config, but not the installed app's version. */
export const RUNNING_APP: RunningApp = {
  platform: Platform.OS === 'ios' ? 'ios' : 'android',
  version: nativeApplicationVersion ?? 'unbekannt',
  build: nativeBuildVersion ?? 'unbekannt',
};
