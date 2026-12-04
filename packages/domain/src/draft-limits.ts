/** Whether the phone no longer keeps a draft the server refused for lost access. */
export function noAccessTimeOver(
  draft: { refusal: { kind: string; at: string } | null },
  now: Date,
): boolean {
  return (
    draft.refusal?.kind === 'no_access' &&
    now.getTime() - Date.parse(draft.refusal.at) >= DRAFT_NO_ACCESS_KEPT_MS
  );
}
/** Whether nobody sends the draft automatically any more: the person has not changed it for seven days. */
export function isPastUnsentLimit(draft: { updatedAt: string }, now: Date = new Date()): boolean {
  return now.getTime() - Date.parse(draft.updatedAt) > DRAFT_UNSENT_LIMIT_MS;
}

/**
 * How long an unsent draft is sent automatically after the person last changed it. Later it shows
 * as „Nicht übertragen“ and goes only when the person deletes it.
 */
export const DRAFT_UNSENT_LIMIT_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * How long a draft stays on the phone after the server refused it for lost access. It is never
 * sent again, and the phone deletes it after this time, whoever uses the phone then. Zero deletes
 * such a draft at once.
 */
export const DRAFT_NO_ACCESS_KEPT_MS = 7 * 24 * 60 * 60 * 1000;
