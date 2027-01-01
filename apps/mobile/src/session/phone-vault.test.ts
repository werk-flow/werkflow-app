import { expect, mock, test } from 'bun:test';

const document = { uri: 'document/' };
const files = new Set<string>();

// Later tests of the same process replace these mocks, and a later mock cannot add a name.
mock.module('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: async () => null,
  setItemAsync: async () => undefined,
  deleteItemAsync: async () => undefined,
}));
mock.module('expo-crypto', () => ({
  getRandomBytesAsync: async () => new Uint8Array(),
  randomUUID: () => '',
  AESEncryptionKey: {},
  AESSealedData: {},
  aesEncryptAsync: async () => undefined,
  aesDecryptAsync: async () => undefined,
}));
mock.module('expo-file-system', () => ({
  Paths: { document },
  Directory: class {},
  UploadType: {},
  FileMode: {},
  /** As on Android, `create` refuses a file that is there and `delete` one that is not. */
  File: class {
    constructor(
      directory: unknown,
      readonly name: string,
    ) {
      expect(directory).toBe(document);
    }
    get exists() {
      return files.has(this.name);
    }
    create() {
      if (this.exists) throw new Error('it already exists');
      files.add(this.name);
    }
    delete() {
      if (!files.delete(this.name)) throw new Error('does not exist');
    }
  },
}));
const { phoneVault } = await import('./phone-vault');

test('a session file the phone does not find counts as not deleted', async () => {
  expect(phoneVault.deleteFile()).rejects.toThrow('does not exist');
  files.add('session');
  await phoneVault.deleteFile();
  expect([...files]).toEqual([]);
});

test('the mark of an ended session keeps its file name, and writing or deleting it twice is no fault', () => {
  expect(phoneVault.hasMark()).toBe(false);
  phoneVault.writeMark();
  phoneVault.writeMark();
  expect([...files]).toEqual(['session-ended']);
  expect(phoneVault.hasMark()).toBe(true);
  phoneVault.deleteMark();
  phoneVault.deleteMark();
  expect([...files]).toEqual([]);
});
