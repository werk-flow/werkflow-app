import { startTransition, useEffect, useLayoutEffect, useMemo, useState } from 'react';

const listeners = new Set<() => void>();
// Next.js commits a navigation as a transition, so a commit's passive effects
// run in a later task and a keystroke can land in between.
function notify(): void {
  startTransition(() => {
    for (const listener of listeners) listener();
  });
}
window.addEventListener('popstate', notify);
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const router = {
  push(href: string): void {
    window.listNavigationContract.requests.push(href);
  },
  replace(href: string): void {
    window.listNavigationContract.requests.push(href);
  },
  prefetch(): void {},
  refresh(): void {
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  },
};
declare global {
  interface Window {
    listNavigationContract: {
      requests: string[];
      /** The search React last drew. It draws two quick commits as one, so the first may never show. */
      drawn: string;
      commit: (href: string, historyNavigation?: boolean) => void;
    };
  }
}
window.listNavigationContract = {
  requests: [],
  drawn: window.location.search,
  commit(href, historyNavigation = false): void {
    window.history.replaceState({}, '', href);
    if (historyNavigation) window.dispatchEvent(new PopStateEvent('popstate'));
    else notify();
  },
};
export function useRouter(): typeof router {
  return router;
}
export function usePathname(): string {
  return window.location.pathname;
}
export function useSearchParams(): URLSearchParams {
  const [search, setSearch] = useState(() => window.location.search);
  useEffect(() => {
    const read = (): void => setSearch(window.location.search);
    // A commit between the first render and this effect found no listener.
    read();
    return subscribe(read);
  }, []);
  useLayoutEffect(() => {
    window.listNavigationContract.drawn = search;
  }, [search]);
  return useMemo(() => new URLSearchParams(search), [search]);
}
