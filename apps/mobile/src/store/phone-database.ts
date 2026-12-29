import { getRandomBytesAsync } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { deleteDatabaseAsync, openDatabaseAsync } from 'expo-sqlite';
import type { DatabaseParts } from '@/store/device-store';

/** e2e/run.ts reads the file by this name on both phones and proves that it is encrypted. */
const FILE_NAME = 'werkflow.db';
const REFUSALS = 'report-refusals';
const KEY_NAME = 'store-key';
/** The iPhone gives the key out only while it is unlocked, and to no backup and no other phone. */
const KEY_OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const databaseExists = (): boolean => new File(Paths.document, FILE_NAME).exists;

/** The phone's own parts: the key in the Keychain or Android's Keystore, SQLCipher, a file of the app. */
export const phoneDatabase: DatabaseParts = {
  readRefusals: () => SecureStore.getItemAsync(REFUSALS, KEY_OPTIONS),
  writeRefusals: (value) =>
    value === null
      ? SecureStore.deleteItemAsync(REFUSALS, KEY_OPTIONS)
      : SecureStore.setItemAsync(REFUSALS, value, KEY_OPTIONS),
  readKey: () => SecureStore.getItemAsync(KEY_NAME, KEY_OPTIONS),
  writeKey: (key) => SecureStore.setItemAsync(KEY_NAME, key, KEY_OPTIONS),
  deleteKey: () => SecureStore.deleteItemAsync(KEY_NAME, KEY_OPTIONS),
  createKey: async () =>
    Array.from(await getRandomBytesAsync(32), (byte) => byte.toString(16).padStart(2, '0')).join(''),
  fileExists: async () => databaseExists(),
  open: async () => {
    const database = await openDatabaseAsync(FILE_NAME, {}, Paths.document.uri);
    return {
      exec: (sql) => database.execAsync(sql),
      run: async (sql, values) => {
        await database.runAsync(sql, values);
      },
      first: (sql, values = []) => database.getFirstAsync(sql, values),
      all: (sql, values) => database.getAllAsync(sql, values),
      close: () => database.closeAsync(),
    };
  },
  deleteFile: async () => {
    if (databaseExists()) await deleteDatabaseAsync(FILE_NAME, Paths.document.uri);
  },
};
