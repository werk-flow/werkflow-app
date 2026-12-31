import { Suspense, startTransition, use, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { BannerProvider } from '@/components/ui/banner';

declare global {
  interface Window {
    /** Applies the page's one change after hydration: a server refresh or an own-action echo. */
    hydrationContract: { change: () => void; clickOnLayout?: HTMLElement; codeArrives?: () => void };
    /** Root commits counted by the spec's DevTools hook. */
    hydrationCommits: { count: number };
    /** The instruction page for the office, or with a second step. */
    uiContractInstructionPage?: { office?: boolean; twoSteps?: boolean };
  }
}

const pendingNavigation = new Promise<never>(() => undefined);

// Stands in for the flash banner's `router.replace`: a mount effect inside the
// hydrated boundary starts a route transition that stays pending, so the
// boundary's idle-priority mount updates wait behind it.
function PendingRouteTransition(): null {
  const [navigating, setNavigating] = useState(false);
  if (navigating) use(pendingNavigation);
  useEffect(() => {
    startTransition(() => setNavigating(true));
    document.title = 'Route wird geladen';
  }, []);
  return null;
}

export function HydratedPage({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <Suspense fallback={<p>Lädt</p>}>
          {children}
          <PendingRouteTransition />
        </Suspense>
      </main>
    </BannerProvider>
  );
}

function ListPage({ readyTitle, children }: { readyTitle: string; children: ReactNode }): React.JSX.Element {
  // React has attached the row handlers, but the media query has yet to subscribe.
  useLayoutEffect(() => window.hydrationContract.clickOnLayout?.click(), []);
  useEffect(() => {
    document.title = readyTitle;
  }, [readyTitle]);
  return <>{children}</>;
}

/** Server-renders the page and hydrates it, so the boundary hydrates at offscreen priority as in the app. */
export function hydratePage(root: HTMLElement, page: ReactNode): void {
  root.innerHTML = renderToString(page);
  hydrateRoot(root, page);
}

/** As `hydratePage`, but the server's frame of the list stays until the spec has measured it. */
export function hydrateListOnChange(root: HTMLElement, readyTitle: string, list: ReactNode): void {
  const page = <ListPage readyTitle={readyTitle}>{list}</ListPage>;
  root.innerHTML = renderToString(page);
  window.hydrationContract = { change: () => void hydrateRoot(root, page) };
}
