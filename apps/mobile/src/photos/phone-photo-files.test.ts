import { expect, mock, test } from 'bun:test';
import { app, quiet } from './fixtures';
import { gpsPhoto } from './gps-photo.fixture';

const cache = 'file:///cache';
const scratch = cache + '/ImageManipulator';
const temporary = scratch + '/render.jpg';
const renders = new Set<string>();
let fault = '';

class CacheFile {
  constructor(readonly uri: string) {}
  get size() {
    return fault === 'stat' ? 0 : gpsPhoto.length;
  }
  async bytes() {
    return Buffer.from(fault === 'short' ? gpsPhoto.subarray(0, -2) : gpsPhoto);
  }
  delete() {
    if (fault === 'busy') throw new Error('device busy');
    renders.delete(this.uri);
  }
}
class CacheDirectory {
  constructor(
    readonly parent: { uri: string },
    readonly name: string,
  ) {}
  get exists() {
    return this.parent.uri + '/' + this.name === scratch;
  }
  list() {
    return [...renders].map((uri) => new CacheFile(uri));
  }
}
mock.module('expo-file-system', () => ({
  File: CacheFile,
  Directory: CacheDirectory,
  Paths: { cache: { uri: cache } },
  UploadType: {},
  FileMode: { ReadOnly: 0 },
}));
mock.module('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: () => ({
      release: () => undefined,
      renderAsync: async () => ({
        release: () => undefined,
        saveAsync: async () => {
          if (fault === 'reject') throw new Error('ERR_IMAGE_WRITE_FAILED');
          renders.add(temporary);
          return { uri: temporary };
        },
      }),
    }),
  },
}));
const { phonePhotoFiles } = await import('./phone-photo-files');

for (const failure of ['reject', 'short', 'stat', 'busy']) {
  test(`native photo storage failure (${failure}) keeps the source retryable and leaves no rendered copy after restart`, async () => {
    const { phone, photos, picture, signIn } = app();
    await signIn('anna');
    const taken = picture();
    const keep = phone.files.keep;
    fault = failure;
    phone.files.keep = phonePhotoFiles.keep;
    phone.files.sizeOf = phonePhotoFiles.sizeOf;
    phone.files.clearRenders = phonePhotoFiles.clearRenders;
    expect(await photos.save(taken)).toBe('not_saved');
    expect(phone.disk.cache.has(taken.source)).toBe(true);
    expect(phone.server.documents).toEqual([]);
    if (failure === 'busy') expect(renders.has(temporary)).toBe(true);
    if (failure !== 'busy') fault = '';
    phone.files.keep = keep;
    expect(await photos.save(taken)).toBe('on_device');
    await photos.send();
    await quiet();
    expect(phone.server.documents).toEqual([taken.documentId]);
    if (failure === 'busy') expect(renders.has(temporary)).toBe(true);
    fault = '';
    await app(phone).photos.tidy();
    expect(renders.size).toBe(0);
    expect(phone.disk.cache.size).toBe(0);
  });
}
