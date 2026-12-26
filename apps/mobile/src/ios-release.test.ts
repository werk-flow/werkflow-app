import { expect, test } from 'bun:test';
import { checkPrivacy, encryptionInventory } from '../e2e/ios-release';

const entry = (category: string, ...reasons: string[]) => ({
  NSPrivacyAccessedAPIType: `NSPrivacyAccessedAPICategory${category}`,
  NSPrivacyAccessedAPITypeReasons: reasons,
});
const app = [
  entry('FileTimestamp', 'C617.1'),
  entry('UserDefaults', 'CA92.1'),
  entry('SystemBootTime', '35F9.1'),
];
const files = [entry('FileTimestamp', '0A2A.1', '3B52.1'), entry('DiskSpace', '85F4.1', 'E174.1')];

test('the app and the framework must each declare their own API categories', () => {
  for (const [owner, entries] of [
    ['app', app],
    ['ExpoFileSystem', files],
  ] as const) {
    expect(() => checkPrivacy(owner, { NSPrivacyAccessedAPITypes: entries })).not.toThrow();
    for (const item of entries) {
      const rest = entries.filter((other) => other !== item);
      expect(() => checkPrivacy(owner, { NSPrivacyAccessedAPITypes: rest })).toThrow(
        `${owner} PrivacyInfo.xcprivacy`,
      );
    }
  }
});

test('a reason under another category cannot replace the missing file timestamp reason', () => {
  const moved = [entry('FileTimestamp', '0A2A.1'), entry('DiskSpace', '85F4.1', 'E174.1', '3B52.1')];
  expect(() => checkPrivacy('ExpoFileSystem', { NSPrivacyAccessedAPITypes: moved })).toThrow(
    'FileTimestamp reason 3B52.1',
  );
});

test('missing or malformed privacy entries fail even when other reasons are present', () => {
  expect(() => checkPrivacy('app', {})).toThrow();
  expect(() => checkPrivacy('app', { NSPrivacyAccessedAPITypes: [...app, entry('Other')] })).toThrow();
});

test('the export inventory needs SQLCipher, session encryption and key storage in the executable', () => {
  const markers = ['cipher_version', 'AesCryptoModule', 'SecureStoreModule'];
  const binary = (names: string[]) => Buffer.from(names.join('\0'));
  expect(encryptionInventory(binary(markers))).toEqual([
    expect.stringContaining('SQLCipher'),
    expect.stringContaining('AES-256-GCM'),
    expect.stringContaining('Keychain'),
  ]);
  for (const marker of markers)
    expect(() => encryptionInventory(binary(markers.filter((name) => name !== marker)))).toThrow(marker);
});
