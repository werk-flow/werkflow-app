/** How often one deadline asks: once when it passes, once more a tick later. */
const DEADLINE_ASKS = 2;

/**
 * The shared minute tick of one deadline (epoch milliseconds): it asks for a
 * refresh on the first tick past the deadline and once more on the next, for a
 * browser clock up to a minute ahead of the database's, then never again. A
 * failed refresh is the view's own retry, never a tick that keeps asking.
 */
export function deadlineTick(deadline: number, refresh: () => void): () => void {
  let asked = 0;
  return () => {
    if (asked >= DEADLINE_ASKS || Date.now() < deadline) return;
    asked += 1;
    refresh();
  };
}
