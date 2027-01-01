import { Suspense, lazy, useEffect, type ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { PageHeaderActions, PageHeaderSlot, PageHeaderSlotProvider } from '@/components/shared/page-action';
import '../hydration-boundaries';
import { mountHydration } from '../mount-fixture';

function LatePage(): React.JSX.Element {
  return (
    <>
      <PageHeaderActions>
        <output aria-label="Anzahl">12 Aufträge</output>
      </PageHeaderActions>
      <p>Liste der Aufträge</p>
    </>
  );
}

function LateLoadingView(): React.JSX.Element {
  return <p>Lädt</p>;
}

// Tells the spec that the header's slot has registered, which the page itself does not show.
function MountedFrame(): null {
  useEffect(() => {
    document.title = 'Kopf übernommen';
  }, []);
  return null;
}

// A route whose loading view and content come from the same late download. Without the `main` between the
// provider and the page's boundary, the loop does not start and the spec passes on the broken code.
function Route({ loading, children }: { loading: ReactNode; children: ReactNode }): React.JSX.Element {
  return (
    <Suspense fallback={<p>Seite lädt</p>}>
      <PageHeaderSlotProvider>
        <header>
          <PageHeaderSlot summary />
          <MountedFrame />
        </header>
        <main>
          <Suspense fallback={loading}>{children}</Suspense>
        </main>
      </PageHeaderSlotProvider>
    </Suspense>
  );
}

function mountLateRoute(root: HTMLElement): void {
  const code = Promise.withResolvers<undefined>();
  const Page = lazy(() => code.promise.then(() => ({ default: LatePage })));
  const LoadingView = lazy(() => code.promise.then(() => ({ default: LateLoadingView })));
  window.hydrationContract = { change: () => undefined, codeArrives: () => code.resolve(undefined) };
  root.innerHTML = renderToString(
    <Route loading={<LateLoadingView />}>
      <LatePage />
    </Route>,
  );
  hydrateRoot(
    root,
    <Route loading={<LoadingView />}>
      <Page />
    </Route>,
  );
}

mountHydration(mountLateRoute);
