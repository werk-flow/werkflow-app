/** How often one deadline asks: once when it passes, once more a tick later. */
const DEADLINE_ASKS = 2;

/**
 * The shared minute tick of a view's deadlines (epoch milliseconds). Each
 * deadline asks for a refresh on the first tick past it and once more on the
 * next, for a browser clock up to a minute ahead of the database's, then never
 * again; one refresh serves every deadline that asks on a tick. `asked` keeps
 * each deadline's count, so a passed deadline that stays listed (an overdue
 * callback, an expiry whose refresh failed) neither asks every minute nor
 * keeps a later deadline from asking. A failed refresh is the view's own
 * retry, never a tick that keeps asking.
 */
export function deadlineTick(
  deadlines: readonly number[],
  refresh: () => void,
  asked: Map<number, number> = new Map(),
): () => void {
  return () => {
    const now = Date.now();
    const due = deadlines.filter((deadline) => now >= deadline && (asked.get(deadline) ?? 0) < DEADLINE_ASKS);
    if (due.length === 0) return;
    for (const deadline of due) asked.set(deadline, (asked.get(deadline) ?? 0) + 1);
    refresh();
  };
}
