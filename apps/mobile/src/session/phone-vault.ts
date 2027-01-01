import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import type { Vault } from '@/session/session-store';

const KEY_NAME = 'session-key';
/** The iPhone gives the key out only while it is unlocked, and to no backup and no other phone. */
const KEY_OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const sessionFile = (): File => new File(Paths.document, 'session');
/** Empty: it names nobody. An update must find it, so its name never changes. */
const endMark = (): File => new File(Paths.document, 'session-ended');
const imported = (key: string): Promise<AESEncryptionKey> => AESEncryptionKey.import(key, 'base64');

/** The phone's own parts: the key in the Keychain or Android's Keystore, AES-256-GCM, a file of the app. */
export const phoneVault: Vault = {
  readKey: () => SecureStore.getItemAsync(KEY_NAME, KEY_OPTIONS),
  writeKey: (key) => SecureStore.setItemAsync(KEY_NAME, key, KEY_OPTIONS),
  deleteKey: () => SecureStore.deleteItemAsync(KEY_NAME, KEY_OPTIONS),
  createKey: async () => (await AESEncryptionKey.generate()).encoded('base64'),
  encrypt: async (text, key) =>
    (await aesEncryptAsync(new TextEncoder().encode(text), await imported(key))).combined(),
  decrypt: async (bytes, key) =>
    new TextDecoder().decode(await aesDecryptAsync(AESSealedData.fromCombined(bytes), await imported(key))),
  readFile: async () => {
    const file = sessionFile();
    return file.exists ? file.bytes() : null;
  },
  writeFile: async (bytes) => {
    await sessionFile().write(bytes);
  },
  // Not asked first whether it exists: Expo also calls a file missing that it cannot read.
  deleteFile: async () => sessionFile().delete(),
  // Expo's calls for the mark are synchronous, so none of them waits behind the key store.
  hasMark: () => endMark().exists,
  writeMark: () => {
    const mark = endMark();
    if (!mark.exists) mark.create();
  },
  deleteMark: () => {
    const mark = endMark();
    if (mark.exists) mark.delete();
  },
};
