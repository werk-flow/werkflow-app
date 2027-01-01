/** Several settings pages can take turns using one body. Its positions go away with the body. */
const places = new WeakMap<HTMLElement, Map<string, number>>();

/**
 * Keeps the person's scroll position in one page body; returns the cleanup. `gone` are the bodies that left
 * the page at the same time.
 *
 * The browser forgets the position in two cases: a page replaces its loading screen, which had a body of its
 * own, and Next sorts the hidden pages anew, which moves their elements. A size observer runs once the body
 * has a box again and before it is painted, so the page never shows at its top first.
 */
export function keepPlace(body: HTMLElement, gone: readonly HTMLElement[]): () => void {
  const previous = places.get(body);
  const positions = previous ?? new Map<string, number>();
  places.set(body, positions);
  // Keep only the position, not a detached tree. Two loading bodies leave no clear predecessor.
  const [first, second] = gone.filter((node) => node.querySelector('[data-slot="skeleton"]'));
  const loading = first && !second ? places.get(first) : undefined;
  let shown = false;
  const observer = new ResizeObserver(() => {
    const appears = !shown && body.clientHeight > 0;
    shown = body.clientHeight > 0;
    if (!appears) return;
    // A replacement may finish loading behind another page. Only now is the address its own.
    const path = window.location.pathname;
    // A reused body can still show another page's position. A new one may have placed itself.
    if (previous || body.scrollTop === 0) body.scrollTop = positions.get(path) ?? loading?.get(path) ?? 0;
    positions.set(path, body.scrollTop);
  });
  observer.observe(body);
  const remember = (): void => {
    if (body.clientHeight > 0) positions.set(window.location.pathname, body.scrollTop);
  };
  // Older browsers lack `navigation`, and so do the types the Next build uses.
  const navigation: unknown = 'navigation' in window ? window.navigation : null;
  const departures = navigation instanceof EventTarget ? navigation : null;
  // The browser reports a scroll with the next frame. A person who leaves before that would come back to an
  // older place, so a navigation reads it too, while the address and the page are still the old ones. A body
  // that has just come back is not placed yet.
  const leave = (): void => {
    if (shown) remember();
  };
  body.addEventListener('scroll', remember, { passive: true });
  departures?.addEventListener('navigate', leave);
  return () => {
    observer.disconnect();
    body.removeEventListener('scroll', remember);
    departures?.removeEventListener('navigate', leave);
  };
}
