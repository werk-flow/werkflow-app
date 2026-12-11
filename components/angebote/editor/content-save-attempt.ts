import { saveOfferContentSchema, type SaveOfferContentInput } from '@/lib/offers/action-schemas';

type ContentSaveAttempt = Pick<SaveOfferContentInput, 'offerId' | 'attemptKey' | 'expectedContentVersion'>;

const attemptSchema = saveOfferContentSchema.pick({
  offerId: true,
  attemptKey: true,
  expectedContentVersion: true,
});

const storageKey = (offerId: string) => `werkflow:offer-content-attempt:${offerId}`;

/** Tab-local retry metadata only. No offer content, prices or personal data. */
export function readContentSaveAttempt(offerId: string) {
  try {
    const stored = sessionStorage.getItem(storageKey(offerId));
    const parsed = attemptSchema.safeParse(stored ? JSON.parse(stored) : null);
    return parsed.success && parsed.data.offerId === offerId ? parsed.data : null;
  } catch {
    // No readable metadata. A save must still persist its key before it can send a write.
    return null;
  }
}

/** Persist before dispatch, so leaving the page during the request keeps its retry key. */
export function keepContentSaveAttempt(input: ContentSaveAttempt) {
  const attempt = attemptSchema.parse(input);
  const previous = readContentSaveAttempt(attempt.offerId);
  const kept = previous?.attemptKey === attempt.attemptKey ? previous : attempt;
  sessionStorage.setItem(storageKey(kept.offerId), JSON.stringify(kept));
  return kept;
}

/** A late answer may clear only its own attempt. */
export function clearContentSaveAttempt(offerId: string, attemptKey: string) {
  if (readContentSaveAttempt(offerId)?.attemptKey === attemptKey)
    sessionStorage.removeItem(storageKey(offerId));
}
