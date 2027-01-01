/** Several settings pages can take turns using one body. Its positions go away with the body. */
const places = new WeakMap<HTMLElement, Map<string, number>>();
/** The bodies of hidden pages. Each gets its place when its page shows again. */
const away = new WeakSet<Element>();

/** Whether this body still waits for its place, so nothing else may scroll it. */
export function waitsForPlace(body: Element): boolean {
  return away.has(body);
}

/**
 * Keeps the person's scroll position in one page body; returns the cleanup. `gone` are the bodies that left
 * the page at the same time.
 *
 * The browser forgets the position in two cases: a page replaces its loading screen, which had a body of its
 * own, and Next sorts the hidden pages anew, which moves their elements. React hides and shows a page through
 * the style of an element around the body, so the body gets its place in the same task, before anyone can
 * see or leave it. A size observer runs once a frame: it misses a page that was away for less than one.
 * It places only a body that gets its first box later.
 */
export function keepPlace(body: HTMLElement, gone: readonly HTMLElement[]): () => void {
  const previous = places.get(body);
  const positions = previous ?? new Map<string, number>();
  places.set(body, positions);
  // Keep only the position, not a detached tree. Two loading bodies leave no clear predecessor.
  const [first, second] = gone.filter((node) => node.querySelector('[data-slot="skeleton"]'));
  const loading = first && !second ? places.get(first) : undefined;
  let shown = false;
  const place = (): void => {
    const appears = !shown && body.clientHeight > 0;
    shown = body.clientHeight > 0;
    if (!appears) return;
    away.delete(body);
    // A replacement may finish loading behind another page. Only now is the address its own.
    const path = window.location.pathname;
    // A reused body can still show another page's position. A new one may have placed itself.
    if (previous || body.scrollTop === 0) body.scrollTop = positions.get(path) ?? loading?.get(path) ?? 0;
    positions.set(path, body.scrollTop);
  };
  const sizes = new ResizeObserver(place);
  sizes.observe(body);
  const pages = new MutationObserver(() => {
    if (!body.closest('[style*="display: none"]')) return place();
    shown = false;
    away.add(body);
  });
  for (let node: HTMLElement | null = body; node; node = node.parentElement)
    pages.observe(node, { attributeFilter: ['style'] });
  const remember = (): void => {
    if (body.clientHeight > 0) positions.set(window.location.pathname, body.scrollTop);
  };
  // Older browsers lack `navigation`, and so do the types the Next build uses.
  const navigation: unknown = 'navigation' in window ? window.navigation : null;
  const departures = navigation instanceof EventTarget ? navigation : null;
  // The browser reports a scroll with the next frame. A person who leaves before that would come back to an
  // older place, so a navigation reads it too, while the address and the page are still the old ones. A body
  // that is not placed yet stores nothing: its page can show while the address is still the one before.
  const leave = (): void => {
    if (shown) remember();
  };
  body.addEventListener('scroll', remember, { passive: true });
  departures?.addEventListener('navigate', leave);
  return () => {
    sizes.disconnect();
    pages.disconnect();
    away.delete(body);
    body.removeEventListener('scroll', remember);
    departures?.removeEventListener('navigate', leave);
  };
}
