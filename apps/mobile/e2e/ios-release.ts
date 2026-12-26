import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from '@werkflow/contracts/zod';
import { output } from './devices.ts';

// React Native aggregates its own reasons and those of the pods (including expo-file-system)
// in the app's PrivacyInfo.xcprivacy. Check that copy, not a dependency's resource bundle.
const required = {
  FileTimestamp: ['C617.1', '0A2A.1', '3B52.1'],
  DiskSpace: ['E174.1', '85F4.1'],
  SystemBootTime: ['35F9.1'],
  UserDefaults: ['CA92.1'],
};

const manifest = z.object({
  NSPrivacyAccessedAPITypes: z.array(
    z.object({
      NSPrivacyAccessedAPIType: z.string(),
      NSPrivacyAccessedAPITypeReasons: z.array(z.string().min(1)).min(1),
    }),
  ),
});

/** Each reason must belong to its own API category in the built app. */
export function checkPrivacy(info: unknown): void {
  const { NSPrivacyAccessedAPITypes: entries } = manifest.parse(info);
  for (const [category, reasons] of Object.entries(required)) {
    const entry = entries.find(
      (item) => item.NSPrivacyAccessedAPIType === `NSPrivacyAccessedAPICategory${category}`,
    );
    for (const reason of reasons)
      if (!entry?.NSPrivacyAccessedAPITypeReasons.includes(reason))
        throw new Error(`PrivacyInfo.xcprivacy lacks ${category} reason ${reason}.`);
  }
}

// The native modules must be linked. Their uses come from phone-database.ts and phone-vault.ts.
// A compile cannot exercise the store the way the simulator flows do.
export function encryptionInventory(executable: Buffer): string[] {
  const uses = {
    cipher_version: 'Offline database: SQLCipher (expo-sqlite)',
    AesCryptoModule: 'Session file: AES-256-GCM (expo-crypto)',
    SecureStoreModule: 'Database and session keys: iOS Keychain (expo-secure-store)',
  };
  return Object.entries(uses).map(([marker, use]) => {
    if (!executable.includes(marker)) throw new Error(`Missing ${marker} in the iPhone executable: ${use}.`);
    return use;
  });
}

if (import.meta.main) {
  const [app, ...extra] = process.argv.slice(2);
  if (!app || extra.length) throw new Error('Expected one Release-iphoneos/*.app.');
  const executable = output('plutil', ['-extract', 'CFBundleExecutable', 'raw', join(app, 'Info.plist')]);
  const inventory = encryptionInventory(readFileSync(join(app, executable)));
  console.info('Encryption for export review:\n' + inventory.join('\n'));
  checkPrivacy(
    JSON.parse(output('plutil', ['-convert', 'json', '-o', '-', join(app, 'PrivacyInfo.xcprivacy')])),
  );
  console.info('PrivacyInfo.xcprivacy contains all required reasons.');
}
