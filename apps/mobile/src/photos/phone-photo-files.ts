import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { cleanJpeg } from '@/photos/clean-jpeg';
import { Directory, File, FileMode, Paths, UploadType } from 'expo-file-system';
import { TYPE_BYTES } from '@/photos/image-type';
import type { PhotoFiles } from '@/photos/photos';
import { protect } from '../../modules/file-protection';

/** In the app's own storage on both phones: no other app and no gallery reads it. */
const folder = (): Directory => new Directory(Paths.document, 'photos');
const kept = (name: string): File => new File(folder(), name);

/** Where a kept photo lies, for the screen that shows it. */
export const photoUri = (name: string): string => kept(name).uri;

/** UIKit and Glide decode HEIC as well as JPEG and apply the source orientation before encoding. */
async function render(uri: string): Promise<Uint8Array | null> {
  const context = ImageManipulator.manipulate(uri);
  try {
    const image = await context.renderAsync().catch(() => null);
    if (!image) return null;
    // A failed cache write needs room and a retry. Preserve the source in that case.
    try {
      const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
      const temporary = new File(result.uri);
      try {
        return cleanJpeg(await temporary.bytes());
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
    if (source.uri.startsWith(Paths.cache.uri.replace(/\/?$/, '/')) && source.exists) source.delete();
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
