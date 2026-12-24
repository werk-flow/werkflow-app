// Every permission the built app may ask the phone for, with its reason (Tier 2): a device job reads
// them from the built Release app, so a permission that a dependency or a config plugin brings in
// fails until a person names it here. Both stores publish this list on the app's page.

/** A permission or an Info.plist key, and why the app holds it. */
type Allowed = Readonly<Record<string, string>>;

export const ALLOWED_ANDROID_PERMISSIONS: Allowed = {
  'android.permission.ACCESS_NETWORK_STATE':
    'expo-network says when a connection is back, so that unsent time goes out at once.',
  'android.permission.CAMERA':
    'The person takes photos for an Arbeitsnachweis. The app asks with the first one.',
  'android.permission.INTERNET': 'The app talks to the WerkFlow server.',
  'android.permission.READ_EXTERNAL_STORAGE': "Expo's template adds it; no screen uses it.",
  'android.permission.SYSTEM_ALERT_WINDOW':
    "Expo's template adds it for the developer menu; no screen uses it.",
  'android.permission.VIBRATE': "Expo's template adds it; no screen uses it.",
  'android.permission.WRITE_EXTERNAL_STORAGE': "Expo's template adds it; no screen uses it.",
};

// A development build asks for the local network to find Metro; Expo strips that from a Release build.
export const ALLOWED_IOS_USAGE_DESCRIPTIONS: Allowed = {
  NSCameraUsageDescription:
    'The person takes photos for an Arbeitsnachweis. The app asks with the first one.',
};

/**
 * The permissions `aapt2 dump permissions` says an APK asks for, less the ones the app itself
 * defines: those guard its own receivers and open nothing of the phone.
 */
export function androidPermissions(dump: string): string[] {
  const names = (pattern: RegExp): string[] => [...dump.matchAll(pattern)].flatMap((match) => match[1] ?? []);
  const own = names(/^permission: (\S+)$/gm);
  return names(/^uses-permission(?:-sdk-\d+)?: name='([^']+)'/gm).filter((name) => !own.includes(name));
}

/** The usage descriptions of an Info.plist, as `plutil -convert json` prints it, `…UsageDescriptionDictionary` included. */
export function iosUsageDescriptions(infoPlist: unknown): string[] {
  if (typeof infoPlist !== 'object' || infoPlist === null)
    throw new Error('The Info.plist is no dictionary.');
  return Object.keys(infoPlist).filter((key) => key.includes('UsageDescription'));
}

/** Why the app's permissions fail the list: each one it does not name, and each entry the app no longer holds. */
export function permissionProblems(found: readonly string[], allowed: Allowed): string[] {
  return [
    ...found.filter((name) => !Object.hasOwn(allowed, name)).map((name) => `${name} is not on the list`),
    ...Object.keys(allowed)
      .filter((name) => !found.includes(name))
      .map((name) => `${name} is on the list, but the app does not hold it`),
  ];
}
