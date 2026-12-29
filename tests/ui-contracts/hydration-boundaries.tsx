import {
  Suspense,
  createContext,
  lazy,
  startTransition,
  use,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';

import { JobInstructionItemsCard } from '@/components/auftraege/instructions/job-instruction-items-card';
import { HeldUntilHydrated } from '@/components/auftraege/job-detail/held-until-hydrated';
import { ServerHtmlUntilLoaded } from '@/components/auftraege/job-detail/server-html-until-loaded';
import { BannerProvider } from '@/components/ui/banner';
import { useLiveAuftraegeData } from '@/hooks/use-live-auftraege-data';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { FeedbackContractFixture } from './feedback-boundaries';
import { OfferListContractFixture } from './offer-list-boundaries';
import type { Job, ProjectWithDetails } from '@/lib/jobs/types';
import { instructionSteps } from './instruction-service-boundaries';

export type HydrationFixtureName =
  | 'instruction-hydration'
  | 'auftraege-hydration'
  | 'request-list-hydration'
  | 'offer-list-hydration'
  | 'late-code-hydration';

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

function HydratedPage({ children }: { children: ReactNode }): React.JSX.Element {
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

function InstructionPage(): React.JSX.Element {
  const { office = false, twoSteps = false } = window.uiContractInstructionPage ?? {};
  const [items, setItems] = useState(() => instructionSteps.slice(0, twoSteps ? 2 : 1));
  useEffect(() => {
    // A route refresh delivers a new server list for the same rows.
    window.hydrationContract = {
      change: () =>
        setItems((current) =>
          current.map((item) => ({ ...item, content: `${item.content} (aktualisiert)` })),
        ),
    };
  }, []);
  return (
    <HydratedPage>
      <JobInstructionItemsCard
        jobId="job-1"
        initialItems={items}
        isAdminOrManager={office}
        currentUserActor={null}
      />
    </HydratedPage>
  );
}

const serverJobs: Job[] = [];
const serverProjects: ProjectWithDetails[] = [];
const serverAssignments: Record<string, string[]> = {};

// The Aufträge list's data owner and optimistic overlay, as `AuftraegeContent` composes them.
function AuftraegeList(): React.JSX.Element {
  const { projects, setRawProjects } = useLiveAuftraegeData({
    initialJobs: serverJobs,
    initialProjects: serverProjects,
    initialJobAssignmentMap: serverAssignments,
  });
  const overlay = useOptimisticList({
    items: projects,
    getId: (project) => project.id,
    placement: { strategy: 'no-inserts' },
  });
  const [echoed, setEchoed] = useState(false);
  useEffect(() => {
    // An own action echoes into the rows through a functional update.
    window.hydrationContract = {
      change: () => {
        setEchoed(true);
        setRawProjects((current) => [...current]);
      },
    };
  }, [setRawProjects]);
  return (
    <output aria-label="Eigene Änderung">
      {echoed ? `übernommen, ${overlay.items.length} Projekte` : 'keine'}
    </output>
  );
}

function AuftraegePage(): React.JSX.Element {
  return (
    <HydratedPage>
      <AuftraegeList />
    </HydratedPage>
  );
}

function ListPage({ offers }: { offers: boolean }): React.JSX.Element {
  // React has attached the row handlers, but the media query has yet to subscribe.
  useLayoutEffect(() => window.hydrationContract.clickOnLayout?.click(), []);
  useEffect(() => {
    document.title = offers ? 'Angebote sind bedienbar' : 'Anfragen sind bedienbar';
  }, [offers]);
  return offers ? <OfferListContractFixture /> : <FeedbackContractFixture name="request-list" />;
}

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

/** Server-renders the page and hydrates it, so the boundary hydrates at offscreen priority as in the app. */
export function mountHydrationFixture(root: HTMLElement, name: HydrationFixtureName): void {
  if (name === 'request-list-hydration' || name === 'offer-list-hydration') {
    // The server's frame stays until the spec has measured it.
    const list = <ListPage offers={name === 'offer-list-hydration'} />;
    root.innerHTML = renderToString(list);
    window.hydrationContract = { change: () => void hydrateRoot(root, list) };
    return;
  }
  if (name === 'late-code-hydration') {
    mountLateCodePage(root);
    return;
  }
  const page = name === 'instruction-hydration' ? <InstructionPage /> : <AuftraegePage />;
  root.innerHTML = renderToString(page);
  hydrateRoot(root, page);
}
