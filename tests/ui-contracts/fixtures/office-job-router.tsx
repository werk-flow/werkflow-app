import { Suspense, use, useLayoutEffect } from 'react';
import { callServer } from 'next/dist/client/app-call-server';
import {
  createMutableActionQueue,
  publicAppRouterInstance,
} from 'next/dist/client/components/app-router-instance';
import { createInitialRouterState } from 'next/dist/client/components/router-reducer/create-initial-router-state';
import { useActionQueue } from 'next/dist/client/components/use-action-queue';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { OpenDialogProvider } from '@/components/ui/open-dialog-context';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { instructionSteps, stepsWith, type StepChanges } from '../instruction-service-boundaries';
import { mountFixture } from '../mount-fixture';
import { OfficeJobPage } from '../route-refresh-boundaries';
import { ROUTE_REFRESH_EVENT } from '../route-refresh-event';

// The job page behind Next's real queue and React's real transitions. Only the reducer stands in for
// the server: each refresh and each save opens one page, which the spec answers by its number.
declare global {
  interface Window {
    uiContractPages?: {
      answer: (index: number, changes: StepChanges) => void;
      /** Starts a save that revalidates, so its answer carries the page. */
      save: () => void;
      /** The pages shown after the first one, in order. */
      shown: string[];
    };
  }
}

const data = { r: 'Auftrag', p: false, v: null };
const queue = createMutableActionQueue(
  createInitialRouterState({
    navigatedAt: 0,
    location: null,
    initialRSCPayloadChunks: null,
    initialRSCPayload: {
      c: ['', 'seite-0'],
      q: '',
      i: false,
      S: false,
      m: undefined,
      G: [() => null, null],
      t: { t: { s: '', d: data, c: new Map([['children', { s: '__PAGE__', d: data }]]) }, h: data },
    },
  }),
);

const FIRST_PAGE = '/seite-0';
const pages = [Promise.withResolvers<typeof instructionSteps>()];
const pageAt = (url: string) => {
  const page = pages[Number(url.split('-')[1])];
  if (!page) throw new Error(`No page ${url}.`);
  return page.promise;
};

queue.action = (state, action) => {
  const next = { ...state, canonicalUrl: `/seite-${pages.length}` };
  pages.push(Promise.withResolvers());
  // As in Next: a refresh returns its state at once while the page is loading, a save when it answers.
  return action.type === 'refresh' ? next : pageAt(next.canonicalUrl).then(() => next);
};

const shown: string[] = [];
window.uiContractPages = {
  answer: (index, changes) => {
    const page = pages[index];
    if (!page) throw new Error(`No page ${index} is open.`);
    page.resolve(stepsWith(changes));
  },
  save: () => void callServer('00', []),
  shown,
};
// `useRouter().refresh()` of the contracts sends this event inside the caller's transition.
window.addEventListener(ROUTE_REFRESH_EVENT, () => publicAppRouterInstance.refresh());

/** The page's second refresh hook, as the project lead's fact has one. */
function LeadFact() {
  useRealtimeRouterRefresh({ tables: ['work_leads'] });
  return null;
}

function Page({ url }: { url: string }) {
  const steps = url === FIRST_PAGE ? instructionSteps : use(pageAt(url));
  useLayoutEffect(() => {
    if (url !== FIRST_PAGE) shown.push(url);
  }, [url]);
  return (
    <OfficeJobPage steps={steps}>
      <LeadFact />
    </OfficeJobPage>
  );
}

function Router() {
  return <Page url={useActionQueue(queue).canonicalUrl} />;
}

mountFixture(
  <OpenDialogProvider>
    <RealtimeProvider>
      <Suspense>
        <Router />
      </Suspense>
    </RealtimeProvider>
  </OpenDialogProvider>,
);
