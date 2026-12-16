// Every permission the built app may ask the phone for, with its reason (Tier 2): a device job reads
// them from the built Release app, so a permission that a dependency or a config plugin brings in
// fails until a person names it here. Both stores publish this list on the app's page.

/** A permission or an Info.plist key, and why the app holds it. */
type Allowed = Readonly<Record<string, string>>;

export const ALLOWED_ANDROID_PERMISSIONS: Allowed = {
  'android.permission.INTERNET': 'The app talks to the WerkFlow server.',
};

export const ALLOWED_IOS_USAGE_DESCRIPTIONS: Allowed = {};

/** The permissions `aapt2 dump permissions` names for an APK. */
export function androidPermissions(dump: string): string[] {
  return [...dump.matchAll(/^uses-permission(?:-sdk-\d+)?: name='([^']+)'/gm)].flatMap(
    (match) => match[1] ?? [],
  );
}

/** The usage descriptions of an Info.plist, as `plutil -convert json` prints it. */
export function iosUsageDescriptions(infoPlist: unknown): string[] {
  if (typeof infoPlist !== 'object' || infoPlist === null)
    throw new Error('The Info.plist is no dictionary.');
  return Object.keys(infoPlist).filter((key) => key.endsWith('UsageDescription'));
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
