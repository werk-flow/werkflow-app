import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { DOCUMENT_MAX_FILE_SIZE_BYTES } from '@werkflow/contracts/document-limits';
import { cleanJpeg } from '@/photos/clean-jpeg';
import { Directory, File, FileMode, Paths, UploadType } from 'expo-file-system';
import { TYPE_BYTES } from '@/photos/image-type';
import { pickerActivity } from '@/photos/picker-activity';
import { readDirectoryAsync } from 'expo-file-system/legacy';
import type { PhotoFiles } from '@/photos/photos';
import { protect } from '../../modules/file-protection';

/** In the app's own storage on both phones: no other app and no gallery reads it. */
const folder = (): Directory => new Directory(Paths.document, 'photos');
const kept = (name: string): File => new File(folder(), name);
export const photoUri = (name: string): string => kept(name).uri;

/** UIKit and Glide decode HEIC as well as JPEG and apply the source orientation before encoding. */
async function render(uri: string): Promise<Uint8Array | null> {
  const context = ImageManipulator.manipulate(uri);
  try {
    // A renderer error can be a transient read failure. Leave the source available for retry.
    const image = await context.renderAsync();
    try {
      const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
      const temporary = new File(result.uri);
      try {
        // Android can report success after a short write. The source must stay retryable.
        const bytes = await temporary.bytes();
        const clean = cleanJpeg(bytes);
        if (!clean && (bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9))
          throw new Error('The rendered photo is incomplete.');
        return clean;
      } finally {
        temporary.delete();
      }
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
}

/** The phone's own parts: a protected folder of the app, and Expo's uploads. */
export const phonePhotoFiles: PhotoFiles = {
  startOf: async (uri) => {
    const open = new File(uri).open(FileMode.ReadOnly);
    try {
      return await open.readBytes(TYPE_BYTES);
    } finally {
      open.close();
    }
  },
  sizeOf: async (uri) => {
    const size = new File(uri).size;
    // Expo also returns zero when it cannot read the size.
    if (!size) throw new Error('Cannot read the photo size.');
    return size;
  },
  // Expo writes here on both platforms. This app renders only job photos and serializes saves with cleanup.
  clearRenders: async () => {
    const cache = new Directory(Paths.cache, 'ImageManipulator');
    if (!cache.exists) return;
    for (const entry of cache.list()) if (entry instanceof File && entry.uri.endsWith('.jpg')) entry.delete();
  },
  // expo-image-picker names this folder on both platforms, and only this app's reports open it.
  pickerFiles: async (underLock = false) => {
    const cache = new Directory(Paths.cache, 'ImagePicker');
    if (underLock) {
      // Only a successful listing proves the folder empty. Directory.list can hide a read failure.
      if (!cache.exists && !(await readDirectoryAsync(Paths.cache.uri)).includes('ImagePicker')) return [];
      return (await readDirectoryAsync(cache.uri)).map((name) => new File(cache, name).uri);
    }
    if (pickerActivity.open || !cache.exists) return [];
    return cache.list().map((entry) => new File(cache, entry.name).uri);
  },
  pickerJpeg: async (uri) => {
    const file = new File(uri);
    const size = file.size;
    if (size > DOCUMENT_MAX_FILE_SIZE_BYTES) throw new Error('Camera output too large.');
    const bytes = await file.bytes();
    if (bytes.length !== size) throw new Error('Camera output changed.');
    if (!size) return false;
    // Walk the original through its main scan. The renderer can decode a truncated JPEG.
    if (!cleanJpeg(bytes)) throw new Error('Incomplete camera output.');
    return true;
  },
  keep: async (uri, name) => {
    const bytes = await render(uri);
    if (!bytes) return null;
    const home = folder();
    home.create({ intermediates: true, idempotent: true });
    await protect(home.uri);
    const copy = kept(name);
    copy.create({ overwrite: true });
    await copy.write(bytes);
    await protect(copy.uri);
    if (copy.size !== bytes.length) throw new Error('The saved photo is incomplete.');
    return bytes.length;
  },
  size: async (name) => {
    const file = kept(name);
    const size = file.exists && file.size;
    if (size) return size;
    // Expo reports false or zero for unreadable files. Only a successful listing proves absence.
    const names = await readDirectoryAsync(file.parentDirectory.uri);
    if (names.includes(name)) throw new Error('Cannot read the saved photo size.');
    return null;
  },
  names: async () => {
    const home = folder();
    return home.exists ? home.list().map((entry) => entry.name) : [];
  },
  remove: async (name) => {
    const file = kept(name);
    if (file.exists) file.delete();
  },
  removeSource: async (uri) => {
    const source = new File(uri);
    if (!source.uri.startsWith(Paths.cache.uri.replace(/\/?$/, '/'))) return;
    try {
      source.delete();
    } catch (error) {
      // A false exists flag can mean unreadable. Unlike Directory.list on Android, this call throws on a failed read.
      const names = await readDirectoryAsync(source.parentDirectory.uri);
      if (names.includes(source.name)) throw error;
    }
  },
  // On the iPhone the system goes on with it while the app is closed. On Android it runs in the app's own
  // process and breaks off with it (decision 0013).
  upload: async (name, address, contentType, signal) => {
    const { status } = await kept(name).upload(address, {
      httpMethod: 'PUT',
      uploadType: UploadType.BINARY_CONTENT,
      headers: { 'Content-Type': contentType },
      sessionType: 'background',
      signal,
    });
    return status;
  },
};
