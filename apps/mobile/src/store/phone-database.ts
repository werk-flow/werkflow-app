import { getRandomBytesAsync } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { deleteDatabaseAsync, openDatabaseAsync } from 'expo-sqlite';
import type { DatabaseParts } from '@/store/device-store';

/** e2e/run.ts reads the file by this name on both phones and proves that it is encrypted. */
const FILE_NAME = 'werkflow.db';
const REFUSALS = 'report-refusals';
const TIME_STOPS = 'time-stops';
const KEY_NAME = 'store-key';
/** The iPhone gives the key out only while it is unlocked, and to no backup and no other phone. */
const KEY_OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const databaseExists = (): boolean => new File(Paths.document, FILE_NAME).exists;
const readEntry = (name: string) => SecureStore.getItemAsync(name, KEY_OPTIONS);
const writeEntry = (name: string, value: string | null) =>
  value === null
    ? SecureStore.deleteItemAsync(name, KEY_OPTIONS)
    : SecureStore.setItemAsync(name, value, KEY_OPTIONS);

/** The phone's own parts: the key in the Keychain or Android's Keystore, SQLCipher, a file of the app. */
export const phoneDatabase: DatabaseParts = {
  readRefusals: () => readEntry(REFUSALS),
  writeRefusals: (value) => writeEntry(REFUSALS, value),
  readTimeStops: () => readEntry(TIME_STOPS),
  writeTimeStops: (value) => writeEntry(TIME_STOPS, value),
  readKey: () => readEntry(KEY_NAME),
  writeKey: (key) => writeEntry(KEY_NAME, key),
  deleteKey: () => writeEntry(KEY_NAME, null),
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
