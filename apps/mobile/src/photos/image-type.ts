/** Each type the server takes, by how such a file starts and by the endings its name may have; the first one is given. */
const TYPES = [
  { contentType: 'image/jpeg', start: /^\xff\xd8\xff/, endings: ['jpg', 'jpeg'] },
  { contentType: 'image/png', start: /^\x89PNG\r\n\x1a\n/, endings: ['png'] },
  { contentType: 'image/webp', start: /^RIFF[^]{4}WEBP/, endings: ['webp'] },
  { contentType: 'image/heic', start: /^[^]{4}ftyphe[a-z]{2}/, endings: ['heic', 'heif'] },
  { contentType: 'image/heif', start: /^[^]{4}ftypmif1/, endings: ['heif', 'heic'] },
];
export const PICTURE_TYPES: readonly string[] = TYPES.map(({ contentType }) => contentType);
/** How much of a file tells its type. */
export const TYPE_BYTES = 12;

/**
 * What kind of picture a file is, by its first bytes, and null for anything else. The picker cannot be asked:
 * on Android it names the type of the picture it was given, not of the JPEG it wrote.
 */
export function imageTypeOf(head: Uint8Array): string | null {
  const start = String.fromCharCode(...head.slice(0, TYPE_BYTES));
  return TYPES.find((type) => type.start.test(start))?.contentType ?? null;
}

/** `name` with an ending that fits what the file is, so that the office's computer opens it. */
export function namedAs(name: string, contentType: string): string {
  const endings = TYPES.find((type) => type.contentType === contentType)?.endings ?? [];
  const [, stem = '', ending = ''] = /^(.*?)(?:\.([A-Za-z0-9]{1,5}))?$/.exec(name) ?? [];
  if (!endings[0] || endings.includes(ending.toLowerCase())) return name;
  return `${stem.slice(0, 250) || 'Foto'}.${endings[0]}`;
}
