import { Suspense, createContext, lazy, use, useEffect, useState, type ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { HeldUntilHydrated } from '@/components/auftraege/job-detail/held-until-hydrated';
import { ServerHtmlUntilLoaded } from '@/components/auftraege/job-detail/server-html-until-loaded';
import '../hydration-boundaries';
import { mountHydration } from '../mount-fixture';

const LiveConnection = createContext('getrennt');

// A page whose own code is a later download, below a provider that changes in the meantime.
function LateCodeFrame({ children }: { children: ReactNode }): React.JSX.Element {
  const [connection, setConnection] = useState('getrennt');
  useEffect(() => {
    window.hydrationContract = {
      ...window.hydrationContract,
      change: () => setConnection('verbunden'),
    };
  }, []);
  return (
    <LiveConnection value={connection}>
      <output aria-label="Verbindung">{connection}</output>
      <Suspense fallback={<p>Lädt</p>}>{children}</Suspense>
    </LiveConnection>
  );
}

function LatePage(): React.JSX.Element {
  return (
    <HeldUntilHydrated>
      <input aria-label="Neuen Schritt eingeben" />
      <output aria-label="Verbindung der Seite">{use(LiveConnection)}</output>
    </HeldUntilHydrated>
  );
}

function mountLateCodePage(root: HTMLElement): void {
  const code = Promise.withResolvers<{ default: typeof LatePage }>();
  const load = () => code.promise;
  const LoadedPage = lazy(load);
  window.hydrationContract = {
    change: () => undefined,
    codeArrives: () => code.resolve({ default: LatePage }),
  };
  // The server holds the code: it sends the page inside the wrapper
  // (`lib/ui/held-until-hydrated.test.tsx`).
  root.innerHTML = renderToString(
    <LateCodeFrame>
      <div className="contents">
        <LatePage />
      </div>
    </LateCodeFrame>,
  );
  hydrateRoot(
    root,
    <LateCodeFrame>
      <ServerHtmlUntilLoaded load={load}>
        <LoadedPage />
      </ServerHtmlUntilLoaded>
    </LateCodeFrame>,
  );
}

mountHydration(mountLateCodePage);
