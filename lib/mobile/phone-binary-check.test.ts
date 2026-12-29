import { expect, test } from 'bun:test';
import { checkElf, checkManifest } from '../../scripts/ci/phone-binary-check';

const staging = { variant: 'staging', number: '1042' } as const;
const manifest = `<manifest xmlns:android="http://schemas.android.com/apk/res/android"
  android:versionCode="1042" package="app.werkflow.mobile.staging">
  <uses-sdk android:targetSdkVersion="36" />
  <permission android:name="app.werkflow.mobile.staging.INTERNAL" />
  <uses-permission android:name="app.werkflow.mobile.staging.INTERNAL" />
  <uses-permission android:name="android.permission.INTERNET" />
  <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
  <uses-permission android:name="android.permission.CAMERA" />
  <uses-permission android:name="android.permission.RECORD_AUDIO" />
  <application android:name=".MainApplication" />
</manifest>`;

test('a store manifest may guard its own receivers and rely on the API 36 cleartext default', () => {
  expect(() => checkManifest(manifest, staging)).not.toThrow();
  expect(() =>
    checkManifest(manifest.replaceAll('.staging', ''), { ...staging, variant: 'production' }),
  ).not.toThrow();
});

test.each([
  ['application id', '.staging', '.dev'],
  ['build number', '1042', '1041'],
  ['target API', '36', '35'],
  ['INTERNET has a maximum SDK', 'INTERNET"', 'INTERNET" android:maxSdkVersion="35"'],
  ['debuggable', '<application', '<application android:debuggable="true"'],
  ['usesCleartextTraffic', '<application', '<application android:usesCleartextTraffic="true"'],
  ['networkSecurityConfig', '<application', '<application android:networkSecurityConfig="@xml/http"'],
  ['developer launcher', '.MainApplication', 'expo.modules.devlauncher.launcher.DevLauncherActivity'],
  [
    'READ_MEDIA_AUDIO is not on the list',
    '<application',
    '<uses-permission-sdk-23 android:name="android.permission.READ_MEDIA_AUDIO"/><application',
  ],
  ['INTERNET is on the list', '<uses-permission android:name="android.permission.INTERNET" />', ''],
  ['RECORD_AUDIO is on the list', '<uses-permission android:name="android.permission.RECORD_AUDIO" />', ''],
])('the compiled manifest rejects a violation involving %s', (failure, from, to) => {
  expect(() => checkManifest(manifest.replace(from, to), staging)).toThrow(failure);
});

test('each LOAD segment of a 64-bit library must support 16 KB pages', () => {
  const library = Buffer.alloc(64 + 2 * 56);
  library.set([0x7f, 69, 76, 70, 2, 1]);
  library.writeBigUInt64LE(BigInt(64), 32);
  library.writeUInt16LE(56, 54);
  library.writeUInt16LE(2, 56);
  const check = () => checkElf('libexpo-sqlite.so', library);
  expect(check).toThrow('no LOAD');
  for (const header of [64, 120]) {
    library.writeUInt32LE(1, header);
    library.writeBigUInt64LE(BigInt(16384), header + 48);
  }
  expect(check).not.toThrow();
  library.writeBigUInt64LE(BigInt(4096), 120 + 48);
  expect(check).toThrow('libexpo-sqlite.so: LOAD alignment 4096');
});
