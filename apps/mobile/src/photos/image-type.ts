import type { jobPhotoUploadTicketRequestSchema } from '@werkflow/contracts/uploads';
import type { z } from '@werkflow/contracts/zod';

type ContentType = z.infer<typeof jobPhotoUploadTicketRequestSchema>['contentType'];
/** Each type the server takes and no other, by how such a file starts. */
const TYPES: Record<ContentType, RegExp> = {
  'image/jpeg': /^\xff\xd8\xff/,
  'image/png': /^\x89PNG\r\n\x1a\n/,
  'image/webp': /^RIFF[^]{4}WEBP/,
  'image/heic': /^[^]{4}ftyphe[a-z]{2}/,
  'image/heif': /^[^]{4}ftypmif1/,
};
/** How much of a file tells its type. */
export const TYPE_BYTES = 12;

/**
 * What kind of picture a file is, by its first bytes, and null for anything else. The picker cannot be asked:
 * on Android it names the type of the picture it was given, not of the JPEG it wrote.
 */
export function imageTypeOf(head: Uint8Array): string | null {
  const start = String.fromCharCode(...head.slice(0, TYPE_BYTES));
  return Object.entries(TYPES).find(([, type]) => type.test(start))?.[0] ?? null;
}

/** Keep an existing JPEG ending. Give converted images a name the office can open. */
export function jpegName(name: string): string {
  if (/\.jpe?g$/i.test(name)) return name;
  const stem = name.replace(/\.[A-Za-z0-9]{1,5}$/, '').slice(0, 250);
  return `${stem || 'Foto'}.jpg`;
}
