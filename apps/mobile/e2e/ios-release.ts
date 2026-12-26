import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from '@werkflow/contracts/zod';
import { output } from './devices.ts';

// React Native writes the app manifest. Expo ships its own in the precompiled framework.
// A reason declared by one cannot cover a missing declaration in the other.
const required = {
  app: { FileTimestamp: ['C617.1'], SystemBootTime: ['35F9.1'], UserDefaults: ['CA92.1'] },
  ExpoFileSystem: { FileTimestamp: ['0A2A.1', '3B52.1'], DiskSpace: ['E174.1', '85F4.1'] },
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
export function checkPrivacy(owner: keyof typeof required, info: unknown): void {
  const { NSPrivacyAccessedAPITypes: entries } = manifest.parse(info);
  for (const [category, reasons] of Object.entries(required[owner])) {
    const entry = entries.find(
      (item) => item.NSPrivacyAccessedAPIType === `NSPrivacyAccessedAPICategory${category}`,
    );
    for (const reason of reasons)
      if (!entry?.NSPrivacyAccessedAPITypeReasons.includes(reason))
        throw new Error(`${owner} PrivacyInfo.xcprivacy lacks ${category} reason ${reason}.`);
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
  const privacy = (folder: string): unknown =>
    JSON.parse(output('plutil', ['-convert', 'json', '-o', '-', join(folder, 'PrivacyInfo.xcprivacy')]));
  checkPrivacy('app', privacy(app));
  checkPrivacy(
    'ExpoFileSystem',
    privacy(join(app, 'Frameworks/ExpoFileSystem.framework/expo-file-system_ExpoFileSystem.bundle')),
  );
  console.info('The app and ExpoFileSystem privacy manifests contain all required reasons.');
}
