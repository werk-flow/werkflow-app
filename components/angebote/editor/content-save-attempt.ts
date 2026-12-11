import type { z } from '@/lib/zod';
import { saveOfferContentSchema, type SaveOfferContentInput } from '@/lib/offers/action-schemas';
import { saveOfferContent } from '@/lib/offers/actions';
import { ownWrites } from '@/lib/realtime/own-writes';
import { uuidSchema } from '@/lib/validation/uuid';

const attemptSchema = saveOfferContentSchema
  .pick({
    offerId: true,
    attemptKey: true,
    expectedContentVersion: true,
  })
  .extend({ userId: uuidSchema });
type ContentSaveAttempt = z.infer<typeof attemptSchema>;

type AttemptOwner = Pick<ContentSaveAttempt, 'offerId' | 'userId'>;
const storageKey = ({ offerId, userId }: AttemptOwner) =>
  `werkflow:offer-content-attempt:${offerId}:${userId}`;

/** Tab-local retry metadata with its opaque auth owner; no content, prices, names or email. */
export function readContentSaveAttempt(owner: AttemptOwner) {
  try {
    const stored = sessionStorage.getItem(storageKey(owner));
    const parsed = attemptSchema.safeParse(stored ? JSON.parse(stored) : null);
    return parsed.success && parsed.data.offerId === owner.offerId && parsed.data.userId === owner.userId
      ? parsed.data
      : null;
  } catch {
    // No readable metadata. A save must still persist its key before it can send a write.
    return null;
  }
}

/** Persist before dispatch, so leaving the page during the request keeps its retry key. */
function keepContentSaveAttempt(input: ContentSaveAttempt) {
  const attempt = attemptSchema.parse(input);
  const previous = readContentSaveAttempt(attempt);
  const kept = previous?.attemptKey === attempt.attemptKey ? previous : attempt;
  sessionStorage.setItem(storageKey(kept), JSON.stringify(kept));
  return kept;
}

/** A late answer may clear only its own attempt. */
function clearContentSaveAttempt(attempt: ContentSaveAttempt) {
  if (readContentSaveAttempt(attempt)?.attemptKey === attempt.attemptKey)
    sessionStorage.removeItem(storageKey(attempt));
}

/** Without a profile, preserve ordinary in-memory saves and leave browser storage alone. */
export async function saveTrackedContent({
  userId,
  ...input
}: SaveOfferContentInput & { userId: string | null }) {
  const stored = userId ? keepContentSaveAttempt({ ...input, userId }) : null;
  const attempt = stored ?? { ...input, userId };
  const result = await ownWrites.track(
    saveOfferContent({ ...input, expectedContentVersion: attempt.expectedContentVersion }),
  );
  // Only these refusals follow replay lookup. Earlier failures cannot resolve a lost answer.
  if (
    stored &&
    (result.success ||
      [
        'offer_changed',
        'offer_not_editable',
        'article_not_found',
        'leistung_not_found',
        'price_condition_not_found',
      ].includes(result.error))
  )
    clearContentSaveAttempt(stored);
  return { ...result, attempt };
}
