import { Directory, File, FileMode, Paths, UploadType } from 'expo-file-system';
import { TYPE_BYTES } from '@/photos/image-type';
import type { PhotoFiles } from '@/photos/photos';
import { protect } from '../../modules/file-protection';

/** In the app's own storage on both phones: no other app and no gallery reads it. */
const folder = (): Directory => new Directory(Paths.document, 'photos');
const kept = (name: string): File => new File(folder(), name);

/** Where a kept photo lies, for the screen that shows it. */
export const photoUri = (name: string): string => kept(name).uri;

/** The phone's own parts: a protected folder of the app, and Expo's uploads. */
export const phonePhotoFiles: PhotoFiles = {
  sizeOf: async (uri) => new File(uri).size,
  startOf: async (uri) => {
    const open = new File(uri).open(FileMode.ReadOnly);
    try {
      return await open.readBytes(TYPE_BYTES);
    } finally {
      open.close();
    }
  },
  keep: async (uri, name) => {
    const home = folder();
    home.create({ intermediates: true, idempotent: true });
    await protect(home.uri);
    const source = new File(uri);
    const copy = kept(name);
    await source.copy(copy, { overwrite: true });
    // A copy may bring the protection of its source along.
    await protect(copy.uri);
    if (copy.size !== source.size) throw new Error('The copy of the photo is not whole.');
  },
  size: async (name) => {
    const file = kept(name);
    return file.exists ? file.size : null;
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
    if (source.uri.startsWith(Paths.cache.uri) && source.exists) source.delete();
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
