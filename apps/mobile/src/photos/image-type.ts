import type { jobPhotoUploadTicketRequestSchema } from '@werkflow/contracts/uploads';
import type { z } from '@werkflow/contracts/zod';

type ContentType = z.infer<typeof jobPhotoUploadTicketRequestSchema>['contentType'];
/** Each type the server takes and no other, by how such a file starts and by the endings its name may have; the first one is given. */
const TYPES: Record<ContentType, { start: RegExp; endings: readonly string[] }> = {
  'image/jpeg': { start: /^\xff\xd8\xff/, endings: ['jpg', 'jpeg'] },
  'image/png': { start: /^\x89PNG\r\n\x1a\n/, endings: ['png'] },
  'image/webp': { start: /^RIFF[^]{4}WEBP/, endings: ['webp'] },
  'image/heic': { start: /^[^]{4}ftyphe[a-z]{2}/, endings: ['heic', 'heif'] },
  'image/heif': { start: /^[^]{4}ftypmif1/, endings: ['heif', 'heic'] },
};
/** How much of a file tells its type. */
export const TYPE_BYTES = 12;

/**
 * What kind of picture a file is, by its first bytes, and null for anything else. The picker cannot be asked:
 * on Android it names the type of the picture it was given, not of the JPEG it wrote.
 */
export function imageTypeOf(head: Uint8Array): string | null {
  const start = String.fromCharCode(...head.slice(0, TYPE_BYTES));
  return Object.entries(TYPES).find(([, type]) => type.start.test(start))?.[0] ?? null;
}

/** `name` with an ending that fits what the file is, so that the office's computer opens it. */
export function namedAs(name: string, contentType: string): string {
  const endings = Object.entries(TYPES).find(([type]) => type === contentType)?.[1].endings ?? [];
  const [, stem = '', ending = ''] = /^(.*?)(?:\.([A-Za-z0-9]{1,5}))?$/.exec(name) ?? [];
  if (!endings[0] || endings.includes(ending.toLowerCase())) return name;
  return `${stem.slice(0, 250) || 'Foto'}.${endings[0]}`;
}
