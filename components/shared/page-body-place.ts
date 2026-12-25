/** Where the person left a page body, and the page it stood on. */
type Place = { path: string; top: number };

const places = new WeakMap<HTMLElement, Place>();

/** The place of the loading screen that the body's page replaces. A page opened anew starts at its top. */
function loadingPlace(path: string, gone: readonly HTMLElement[]): number {
  const loading = gone.find((body) => body.querySelector('[data-slot="skeleton"]'));
  const place = loading && places.get(loading);
  return place?.path === path ? place.top : 0;
}

/**
 * Keeps the person's scroll position in one page body; returns the cleanup. `gone` are the bodies that left
 * the page at the same time.
 *
 * The browser forgets the position in two cases: a page replaces its loading screen, which had a body of its
 * own, and Next sorts the hidden pages anew, which moves their elements. A size observer runs once the body
 * has a box again and before it is painted, so the page never shows at its top first.
 */
export function keepPlace(body: HTMLElement, gone: readonly HTMLElement[]): () => void {
  const path = window.location.pathname;
  const left = places.get(body);
  const place: Place = { path, top: left?.path === path ? left.top : loadingPlace(path, gone) };
  // The settings frame took its body back for another page, and the browser still knows the old position.
  if (left && left.path !== path) body.scrollTop = 0;
  places.set(body, place);
  let shown = false;
  const observer = new ResizeObserver(() => {
    const appears = !shown && body.clientHeight > 0;
    shown = body.clientHeight > 0;
    // A page that already placed itself, such as a chat at its end, keeps that place.
    if (appears && body.scrollTop === 0) body.scrollTop = place.top;
  });
  observer.observe(body);
  const remember = (): void => {
    if (body.clientHeight === 0) return;
    place.path = window.location.pathname;
    place.top = body.scrollTop;
  };
  body.addEventListener('scroll', remember, { passive: true });
  return () => {
    observer.disconnect();
    body.removeEventListener('scroll', remember);
  };
}
