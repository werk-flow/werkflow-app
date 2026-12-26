/** Where the person left a page body, and the page it stood on. */
type Place = { path: string; top: number };

const places = new WeakMap<HTMLElement, Place>();

/**
 * Keeps the person's scroll position in one page body; returns the cleanup. `gone` are the bodies that left
 * the page at the same time.
 *
 * The browser forgets the position in two cases: a page replaces its loading screen, which had a body of its
 * own, and Next sorts the hidden pages anew, which moves their elements. A size observer runs once the body
 * has a box again and before it is painted, so the page never shows at its top first.
 */
export function keepPlace(body: HTMLElement, gone: readonly HTMLElement[]): () => void {
  const left = places.get(body);
  // Keep only the position, not a detached tree. Two loading bodies leave no clear predecessor.
  const [first, second] = gone.filter((node) => node.querySelector('[data-slot="skeleton"]'));
  const loading = first && !second ? places.get(first) : undefined;
  let place: Place | undefined;
  let shown = false;
  const observer = new ResizeObserver(() => {
    const appears = !shown && body.clientHeight > 0;
    shown = body.clientHeight > 0;
    if (!appears) return;
    if (!place) {
      // A replacement can arrive hidden behind another page. Only now is the address its own.
      const path = window.location.pathname;
      if (left && left.path !== path) body.scrollTop = 0;
      place = left?.path === path ? left : { path, top: loading?.path === path ? loading.top : 0 };
      places.set(body, place);
    }
    // A page that already placed itself, such as a chat at its end, keeps that place.
    if (body.scrollTop === 0) body.scrollTop = place.top;
  });
  observer.observe(body);
  const remember = (): void => {
    if (!place || body.clientHeight === 0) return;
    place.path = window.location.pathname;
    place.top = body.scrollTop;
  };
  body.addEventListener('scroll', remember, { passive: true });
  return () => {
    observer.disconnect();
    body.removeEventListener('scroll', remember);
  };
}
