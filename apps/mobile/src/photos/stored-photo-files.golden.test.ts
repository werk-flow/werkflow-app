import { expect, mock, test } from 'bun:test';
import { gpsPhoto } from './gps-photo.fixture';

// The path of an unsent photo is the only way back to it. Never change it: an update must find the photo.
const FOLDER = 'document/photos';
const PHOTO = 'f0000000-0000-4000-8000-000000000001';
const files = new Map<string, Uint8Array>();
const uriOf = (parent: string | { uri: string }, name?: string) =>
  [typeof parent === 'string' ? parent : parent.uri, name].filter(Boolean).join('/');

class StoredFile {
  readonly uri: string;
  constructor(parent: string | { uri: string }, name?: string) {
    this.uri = uriOf(parent, name);
  }
  get name() {
    return this.uri.slice(this.uri.lastIndexOf('/') + 1);
  }
  get exists() {
    return files.has(this.uri);
  }
  get size() {
    return files.get(this.uri)?.length ?? 0;
  }
  create() {
    files.set(this.uri, new Uint8Array());
  }
  async bytes() {
    return files.get(this.uri);
  }
  async write(bytes: Uint8Array) {
    files.set(this.uri, bytes);
  }
  async upload(address: string) {
    return { status: address === 'https://storage.example.test' && this.exists ? 200 : 404 };
  }
  delete() {
    files.delete(this.uri);
  }
}
class StoredFolder {
  readonly uri: string;
  readonly exists = true;
  constructor(parent: string | { uri: string }, name?: string) {
    this.uri = uriOf(parent, name);
  }
  create() {}
  list() {
    return [...files.keys()]
      .filter((uri) => uri.startsWith(this.uri + '/'))
      .map((uri) => new StoredFile(uri));
  }
}
mock.module('expo-file-system/legacy', () => ({ readDirectoryAsync: async () => [] }));
mock.module('expo-file-system', () => ({
  File: StoredFile,
  Directory: StoredFolder,
  Paths: { document: { uri: 'document' }, cache: { uri: 'cache' } },
  UploadType: {},
  FileMode: {},
}));
mock.module('expo-image-manipulator', () => ({
  SaveFormat: {},
  ImageManipulator: {
    manipulate: () => ({
      release: () => undefined,
      renderAsync: async () => ({
        release: () => undefined,
        saveAsync: async () => {
          // Cleaning changes the bytes in place, and other tests read the same picture.
          files.set('cache/render.jpg', Buffer.from(gpsPhoto));
          return { uri: 'cache/render.jpg' };
        },
      }),
    }),
  },
}));
const { phonePhotoFiles } = await import('./phone-photo-files');

test('an update finds, sends and deletes a photo an earlier version kept', async () => {
  files.clear();
  files.set(`${FOLDER}/${PHOTO}`, new Uint8Array(3));
  expect(await phonePhotoFiles.names()).toEqual([PHOTO]);
  expect(await phonePhotoFiles.size(PHOTO)).toBe(3);
  const { signal } = new AbortController();
  expect(await phonePhotoFiles.upload(PHOTO, 'https://storage.example.test', 'image/jpeg', signal)).toBe(200);
  await phonePhotoFiles.remove(PHOTO);
  expect([...files.keys()]).toEqual([]);
});

test('a photo kept today lies where every version looks for it', async () => {
  files.clear();
  const size = await phonePhotoFiles.keep('cache/picked.heic', PHOTO);
  expect([...files.keys()]).toEqual([`${FOLDER}/${PHOTO}`]);
  expect(files.get(`${FOLDER}/${PHOTO}`)?.length).toBe(size ?? 0);
});
