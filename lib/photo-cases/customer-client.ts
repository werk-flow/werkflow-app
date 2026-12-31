import type { ActionResult } from '@/lib/action-result';
import { z } from '@/lib/zod';
import type { CustomerEntry } from './customer-form';
import { PHOTO_FILE_TOPICS } from './customer-motifs';
import type { FurtherAnswer } from './further-request';
import { PHOTO_READABILITIES, type PhotoVerdict } from './photo-check';

// The page behind a photo link talks to the server through these calls. The token travels only in the body, and a
// photo goes straight to the storage.

const businessSchema = z.object({
  name: z.string(),
  /** Its lines, without an empty one. Only the privacy page shows them. */
  address: z.array(z.string()),
  phone: z.string().nullable(),
});
export type CustomerBusiness = z.output<typeof businessSchema>;

export const photoNameSchema = z.object({
  id: z.string(),
  topic: z.enum(PHOTO_FILE_TOPICS),
  slot: z.string(),
});
/** A photo by the id the page gave it, and what it was asked for. */
export type CustomerPhotoName = z.output<typeof photoNameSchema>;

const openedSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('ready'), business: businessSchema, photos: z.array(photoNameSchema) }),
  z.object({ state: z.literal('received'), business: businessSchema }),
  z.object({
    state: z.literal('asked'),
    business: businessSchema,
    request: z.object({ id: z.string(), text: z.string() }),
    photos: z.array(photoNameSchema),
  }),
  z.object({ state: z.literal('withdrawn'), business: businessSchema }),
]);
/** What a link opens. `invalid` is one answer for every link that opens nothing, whatever the reason. */
type OpenedLink = z.output<typeof openedSchema> | { state: 'invalid' };

export type CustomerActions = {
  open: (token: string, signal: AbortSignal) => Promise<ActionResult<{ link: OpenedLink }>>;
  redeem: (code: string, attemptKey: string) => Promise<ActionResult<{ token: string }>>;
  /** `repeated`: an earlier sending had already arrived, and this one changed nothing. */
  send: (token: string, entry: CustomerEntry) => Promise<ActionResult<{ repeated: boolean }>>;
  /** The answer to what the office asked for later; `repeated` as for `send`. */
  answer: (token: string, answer: FurtherAnswer) => Promise<ActionResult<{ repeated: boolean }>>;
  /** Stores a photo the page already shrank. A repeat under the same id stores nothing twice. */
  storePhoto: (token: string, photo: CustomerPhotoName, picture: Blob) => Promise<ActionResult>;
  removePhoto: (token: string, id: string) => Promise<ActionResult>;
  /** Has a stored photo checked. A check that failed answers like one with nothing to say. */
  checkPhoto: (token: string, id: string) => Promise<PhotoVerdict>;
};

/** A call that stalls becomes a failure with its retry, so nothing that waits for it waits for ever. */
const CALL_TIMEOUT_MS = 30_000;

const failureSchema = z.object({ error: z.string() });

async function post<Answer extends z.ZodType>(
  step: 'oeffnen' | 'code' | 'senden' | 'foto-ticket' | 'foto-fertig' | 'foto-entfernen' | 'foto-pruefen',
  body: unknown,
  answer: Answer,
  signal: AbortSignal = AbortSignal.timeout(CALL_TIMEOUT_MS),
): Promise<ActionResult<{ data: z.output<Answer> }>> {
  try {
    const response = await fetch(`/api/fotos/${step}`, {
      method: 'POST',
      // The server reads no cookie here; staging's sign-in in front of it does.
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    const json: unknown = await response.json();
    const parsed = answer.safeParse(json);
    if (response.ok && parsed.success) return { success: true, data: parsed.data };
    const failure = failureSchema.safeParse(json);
    return { success: false, error: failure.success ? failure.data.error : 'unavailable' };
  } catch {
    // No answer arrived: the caller shows the failure with its retry.
    return { success: false, error: 'unavailable' };
  }
}

/** Six megabytes need about a minute on a weak connection; a stalled upload becomes a failure with its retry. */
const UPLOAD_TIMEOUT_MS = 90_000;

async function putPhoto(uploadUrl: string, picture: Blob): Promise<boolean> {
  try {
    const response = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: picture,
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    // The connection broke off: the caller shows the photo as not arrived and sends it again.
    return false;
  }
}

/** Both sendings: the server tells them apart by what they carry. */
async function postSending(
  token: string,
  sent: CustomerEntry | FurtherAnswer,
): Promise<ActionResult<{ repeated: boolean }>> {
  const answer = await post('senden', { token, ...sent }, z.object({ repeated: z.boolean() }));
  return answer.success ? { success: true, repeated: answer.data.repeated } : answer;
}

export const customerActions: CustomerActions = {
  open: async (token, signal) => {
    const answer = await post('oeffnen', { token }, openedSchema, signal);
    if (answer.success) return { success: true, link: answer.data };
    return answer.error === 'photo_link_invalid' ? { success: true, link: { state: 'invalid' } } : answer;
  },
  redeem: async (code, attemptKey) => {
    const answer = await post('code', { code, attemptKey }, z.object({ token: z.string().min(1) }));
    return answer.success ? { success: true, token: answer.data.token } : answer;
  },
  send: postSending,
  answer: postSending,
  storePhoto: async (token, photo, picture) => {
    const ticket = await post(
      'foto-ticket',
      { token, id: photo.id, sizeBytes: picture.size },
      z.object({ uploadUrl: z.string().nullable() }),
    );
    if (!ticket.success) return ticket;
    // An earlier try had arrived, only its answer was lost.
    if (ticket.data.uploadUrl === null) return { success: true };
    if (!(await putPhoto(ticket.data.uploadUrl, picture))) return { success: false, error: 'unavailable' };
    const stored = await post('foto-fertig', { token, ...photo }, z.object({ stored: z.literal(true) }));
    return stored.success ? { success: true } : stored;
  },
  removePhoto: async (token, id) => {
    const removed = await post('foto-entfernen', { token, id }, z.object({ removed: z.literal(true) }));
    return removed.success ? { success: true } : removed;
  },
  checkPhoto: async (token, id) => {
    const checked = await post(
      'foto-pruefen',
      { token, id },
      z.object({ verdict: z.enum(PHOTO_READABILITIES).nullable() }),
    );
    return checked.success ? checked.data.verdict : null;
  },
};
