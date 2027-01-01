import { expect, mock, test } from 'bun:test';
import { app, newPhone, quiet } from './fixtures';
import { cleanJpeg } from './clean-jpeg';
import { gpsPhoto } from './gps-photo.fixture';

const cache = 'file:///cache';
const scratch = cache + '/ImageManipulator';
const pickerFolder = cache + '/ImagePicker';
const temporary = scratch + '/render.jpg';
const cacheFiles = new Set<string>();
let fault = '';
let camera = gpsPhoto;

class CacheFile {
  readonly uri: string;
  constructor(parent: string | CacheDirectory, name?: string) {
    const folder = typeof parent !== 'string' && parent.uri === pickerFolder ? pickerFolder : cache;
    this.uri = typeof parent === 'string' ? parent : folder + '/' + name;
  }
  get exists() {
    return fault !== 'locked' && cacheFiles.has(this.uri);
  }
  get parentDirectory() {
    return { uri: cache };
  }
  get name() {
    return this.uri.slice(this.uri.lastIndexOf('/') + 1);
  }
  private written?: number;
  create() {
    this.written = 0;
  }
  async write(bytes: Uint8Array) {
    this.written = bytes.length - (fault === 'shortCopy' ? 1 : 0);
  }
  get size() {
    return fault === 'stat' ? 0 : (this.written ?? camera.length);
  }
  async bytes() {
    if (this.uri.startsWith(pickerFolder)) {
      if (fault === 'locked') throw new Error('unreadable');
      return Buffer.from(camera);
    }
    if (fault === 'unsupported') return Buffer.from([255, 216, 255, 217]);
    return Buffer.from(fault === 'short' ? gpsPhoto.subarray(0, -2) : gpsPhoto);
  }
  delete() {
    if (fault === 'busy' || fault === 'locked' || !cacheFiles.has(this.uri)) throw new Error('device busy');
    cacheFiles.delete(this.uri);
  }
}
class CacheDirectory {
  readonly create = mock();
  get uri() {
    return this.parent.uri + '/' + this.name;
  }
  constructor(
    readonly parent: { uri: string },
    readonly name: string,
  ) {}
  get exists() {
    return [scratch, pickerFolder].includes(this.uri);
  }
  list() {
    return [...cacheFiles].filter((uri) => uri.startsWith(this.uri + '/')).map((uri) => new CacheFile(uri));
  }
}
mock.module('expo-file-system/legacy', () => ({
  readDirectoryAsync: async (folder: string) => {
    if (fault === 'listing') throw new Error('unreadable');
    return [...cacheFiles]
      .filter((uri) => uri.startsWith(folder + '/'))
      .map((uri) => new CacheFile(uri).name);
  },
}));
mock.module('expo-file-system', () => ({
  File: CacheFile,
  Directory: CacheDirectory,
  Paths: { cache: { uri: cache }, document: { uri: 'file:///document' } },
  UploadType: {},
  FileMode: { ReadOnly: 0 },
}));
mock.module('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: () => ({
      release: () => undefined,
      renderAsync: async () => {
        if (fault === 'read') throw new Error('ERR_FILE_SYSTEM_READ_PERMISSION');
        return {
          release: () => undefined,
          saveAsync: async () => {
            if (fault === 'reject') throw new Error('ERR_IMAGE_WRITE_FAILED');
            cacheFiles.add(temporary);
            return { uri: temporary };
          },
        };
      },
    }),
  },
}));
mock.module('expo-image-picker', () => ({
  getPendingResultAsync: async () => null,
  launchCameraAsync: async () => ({ assets: [] }),
  launchImageLibraryAsync: async () => ({ assets: [] }),
  requestCameraPermissionsAsync: async () => ({ granted: true }),
  UIImagePickerPreferredAssetRepresentationMode: {},
}));
const { pickForReport } = await import('./phone-picker');
const { phonePhotoFiles } = await import('./phone-photo-files');

for (const failure of ['reject', 'short', 'stat', 'busy', 'read']) {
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
    if (failure === 'busy') expect(cacheFiles.has(temporary)).toBe(true);
    if (failure !== 'busy') fault = '';
    phone.files.keep = keep;
    expect(await photos.save(taken)).toBe('on_device');
    await photos.send();
    await quiet();
    expect(phone.server.documents).toEqual([taken.documentId]);
    if (failure === 'busy') expect(cacheFiles.has(temporary)).toBe(true);
    fault = '';
    await app(phone).photos.tidy();
    expect(cacheFiles.size).toBe(0);
    expect(phone.disk.cache.size).toBe(0);
  });
}

test('an unreadable original stays queued through registration and is deleted after restart', async () => {
  const { phone, store, photos, picture, signIn } = app();
  await signIn('anna');
  const taken = picture();
  phone.files.removeSource = phonePhotoFiles.removeSource;
  cacheFiles.add(taken.source);
  fault = 'locked';
  expect(await photos.save(taken)).toBe('on_device');
  await photos.send();
  await quiet();
  expect(phone.server.documents).toEqual([taken.documentId]);
  expect(cacheFiles.has(taken.source)).toBe(true);
  fault = '';
  expect(await store.pendingSources()).toEqual([{ source: taken.source }]);
  const restarted = app(phone);
  await restarted.photos.tidy();
  expect(cacheFiles.has(taken.source)).toBe(false);
  expect(await restarted.store.pendingSources()).toEqual([]);
  // The cache may also have been cleared before the cleanup record was removed.
  await restarted.store.discard(taken.source);
  await restarted.photos.tidy();
  expect(await restarted.store.pendingSources()).toEqual([]);
});

test('a renderer output with an end marker but no image is refused before storage or upload', async () => {
  const { phone, photos, picture, signIn } = app();
  await signIn('anna');
  phone.files.keep = phonePhotoFiles.keep;
  fault = 'unsupported';
  expect(await photos.save(picture())).toBe('unsafe_photo');
  fault = '';
  expect(cacheFiles.size).toBe(0);
  expect(phone.disk.kept.size).toBe(0);
  await photos.send();
  expect(phone.server.documents).toEqual([]);
});

test('a saved photo is missing only when the folder confirms its absence', async () => {
  const name = 'kept.jpg';
  cacheFiles.add(cache + '/' + name);
  try {
    for (fault of ['locked', 'stat']) {
      await expect(phonePhotoFiles.size(name)).rejects.toThrow();
    }
    fault = '';
    expect(await phonePhotoFiles.size(name)).toBe(gpsPhoto.length);
  } finally {
    fault = '';
    cacheFiles.delete(cache + '/' + name);
  }
  expect(await phonePhotoFiles.size(name)).toBeNull();
});

test('the protected JPEG copy must have the complete rendered size', async () => {
  const keep = () => phonePhotoFiles.keep('file:///source', 'copy');
  const expected = cleanJpeg(Buffer.from(gpsPhoto))?.length;
  if (!expected) throw new Error('Rejected a JPEG');
  expect(await keep()).toBe(expected);
  try {
    for (fault of ['stat', 'shortCopy'])
      await expect(keep()).rejects.toThrow('The saved photo is incomplete.');
  } finally {
    fault = '';
  }
});

test("only the picker's own folder is listed for the clean-up, and not while the picker writes there", async () => {
  const left = pickerFolder + '/left.jpeg';
  const others = [cache + '/other.jpeg', temporary];
  for (const uri of [left, ...others]) cacheFiles.add(uri);
  try {
    let whileOpen: string[] | undefined;
    await pickForReport(
      async () => {
        whileOpen = await phonePhotoFiles.pickerFiles();
        return 'failed';
      },
      async () => true,
      () => true,
      async () => undefined,
      { clear: async () => undefined, empty: async () => false, recover: async () => null },
    );
    expect(whileOpen).toEqual([]);
    expect(await phonePhotoFiles.pickerFiles()).toEqual([left]);
  } finally {
    for (const uri of [left, ...others]) cacheFiles.delete(uri);
  }
});

test.each([
  'complete',
  'progressive',
  'trailing',
  'preview',
  'short',
  'empty',
  'two',
  'locked',
  'listing',
  'ios',
])('camera recovery with no Expo result: %s', async (kind) => {
  const running = app(newPhone(kind === 'ios' ? 'ios' : 'android'));
  const uri = pickerFolder + '/camera.jpeg';
  const progressive = Buffer.from(gpsPhoto);
  progressive[progressive.indexOf(Buffer.from([255, 192])) + 1] = 194;
  camera =
    kind === 'progressive'
      ? progressive
      : kind === 'trailing'
        ? Buffer.concat([gpsPhoto, Buffer.from('video')])
        : kind === 'preview'
          ? Buffer.concat([Buffer.from([255, 216, 255, 225, 0, 4, 255, 217]), gpsPhoto.subarray(2, -2)])
          : kind === 'short'
            ? gpsPhoto.subarray(0, -2)
            : kind === 'empty'
              ? Buffer.alloc(0)
              : gpsPhoto;
  fault = kind;
  cacheFiles.add(uri);
  if (kind === 'two') cacheFiles.add(pickerFolder + '/other.jpeg');
  const list = mock(phonePhotoFiles.pickerFiles);
  running.phone.files.pickerFiles = list;
  running.phone.files.pickerJpeg = phonePhotoFiles.pickerJpeg;
  try {
    const result = await pickForReport(
      null,
      async () => true,
      () => true,
      phonePhotoFiles.removeSource,
      running.reports.picker,
    );
    if (kind === 'ios') expect(list).not.toHaveBeenCalled();
    else expect(list).toHaveBeenCalled();
    expect(result).toEqual(
      ['complete', 'trailing', 'progressive'].includes(kind)
        ? [{ uri, name: undefined }]
        : ['ios', 'empty'].includes(kind)
          ? []
          : 'failed',
    );
  } finally {
    cacheFiles.clear();
    fault = '';
    camera = gpsPhoto;
  }
});
