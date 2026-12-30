import { execFileSync } from 'node:child_process';
import { at } from '../../lib/mobile/native-change-label';
import { checkAndroidArchive, checkManifest } from './phone-binary-check';
import { checkStagingConfig } from './phone-update';

/** @internal Check the native update settings independently of Expo's embedded JavaScript config. */
export function checkStagingManifest(xml: string, number: string, url: string) {
  // apkanalyzer prints the channel JSON with literal quotes inside a double-quoted XML attribute.
  const manifest = xml.replace(/android:value="(\{"expo-channel-name":"[a-z]+"\})"/g, "android:value='$1'");
  const metadata = checkManifest(manifest, { variant: 'staging', number })['meta-data'];
  if (!Array.isArray(metadata)) throw new Error('Missing native update settings');
  const setting = (name: string) => {
    const matches = metadata.filter(
      (item: unknown) => at(item, '@android:name') === 'expo.modules.updates.' + name,
    );
    const value = at(matches[0], '@android:value');
    if (matches.length !== 1 || typeof value !== 'string') throw new Error(`Expected one ${name}`);
    return value;
  };
  const headers: unknown = JSON.parse(setting('UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY'));
  if (
    setting('ENABLED') !== 'true' ||
    setting('EXPO_UPDATE_URL') !== url ||
    at(headers, 'expo-channel-name') !== 'staging'
  )
    throw new Error('The APK must receive only staging updates.');
}

if (import.meta.main) {
  const [, , apk, number, runtime] = process.argv;
  if (!apk || !number || !runtime) throw new Error('Usage: phone-apk.ts <apk> <build number> <runtime>');
  const { embedded, read } = checkAndroidArchive(apk, 'apk');
  const config = checkStagingConfig(embedded);
  const url = at(config, 'updates', 'url');
  if (typeof url !== 'string' || read('assets/fingerprint').toString() !== runtime)
    throw new Error('Staging updates would miss this APK.');
  const xml = execFileSync('apkanalyzer', ['manifest', 'print', apk], { encoding: 'utf8' });
  checkStagingManifest(xml, number, url);
}
