import { expect, test } from 'bun:test';
import { checkPrivacy, encryptionInventory } from '../e2e/ios-release';

const entry = (category: string, ...reasons: string[]) => ({
  NSPrivacyAccessedAPIType: `NSPrivacyAccessedAPICategory${category}`,
  NSPrivacyAccessedAPITypeReasons: reasons,
});
const entries = [
  entry('FileTimestamp', '0A2A.1', '3B52.1', 'C617.1'),
  entry('DiskSpace', '85F4.1', 'E174.1'),
  entry('UserDefaults', 'CA92.1'),
  entry('SystemBootTime', '35F9.1'),
];

test('the app must declare each required reason under its own API category', () => {
  expect(() => checkPrivacy({ NSPrivacyAccessedAPITypes: entries })).not.toThrow();
  for (const item of entries) {
    const rest = entries.filter((other) => other !== item);
    expect(() => checkPrivacy({ NSPrivacyAccessedAPITypes: rest })).toThrow('PrivacyInfo.xcprivacy');
  }
  // 3B52.1 is still present, but under the wrong category.
  const moved = [
    entry('FileTimestamp', '0A2A.1', 'C617.1'),
    entry('DiskSpace', '85F4.1', 'E174.1', '3B52.1'),
    ...entries.slice(2),
  ];
  expect(() => checkPrivacy({ NSPrivacyAccessedAPITypes: moved })).toThrow('FileTimestamp reason 3B52.1');
});

test('missing or malformed privacy entries fail even when other reasons are present', () => {
  expect(() => checkPrivacy({})).toThrow();
  expect(() => checkPrivacy({ NSPrivacyAccessedAPITypes: [...entries, entry('Other')] })).toThrow();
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
