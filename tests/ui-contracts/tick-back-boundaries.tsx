// The browser history of one tab around a tick. Next keeps up to three pages mounted but hidden
// (cacheComponents), each under the id of its visit (`bfcacheId`), and shows Back from memory. An older
// page mounts again from the data of its first render. A page here keeps those first props for good, so
// only what the tab itself knows can show a tick on it.
import { Activity, Suspense, use, useEffect, useState } from 'react';
import { JobInstructionItemsCard } from '@/components/auftraege/instructions/job-instruction-items-card';
import {
  JobDetailRefreshGate,
  useJobDetailRefreshHolds,
} from '@/components/auftraege/job-detail/use-job-detail-refresh-gate';
import { WorkLifecycleCard } from '@/components/auftraege/lifecycle/work-lifecycle-card';
import { OFFICE_WORK } from '@/components/auftraege/lifecycle/work-lifecycle-office';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { OpenDialogProvider } from '@/components/ui/open-dialog-context';
import { useLiveView } from '@/hooks/use-live-view';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';
import { instructionSteps } from './instruction-service-boundaries';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';
import { ContractVisit } from './service-boundaries';

declare global {
  interface Window {
    /** How many pages stay mounted; Next keeps three. */
    uiContractKeptPages?: number;
    /** The reads of a live view that follows no checklist step. */
    uiContractOtherViewReads?: number;
    /** A page refresh then runs until the tab leaves the page. */
    uiContractHoldRefresh?: boolean;
  }
}

type PageName = 'Auftrag' | 'Leitung' | 'Übergabe';
type Visit = { id: string; page: PageName; snapshot: WorkLifecycleSnapshot };

/** What the server renders for a new visit. */
const visit = (id: number, page: PageName): Visit => ({
  id: `_b_${id}_`,
  page,
  snapshot: window.uiContractLifecycle.snapshot,
});

const JOB_RELATIONS = { clientId: null, siteId: null, contactId: null };

function JobPage({ snapshot }: Pick<Visit, 'snapshot'>) {
  return (
    <>
      <JobDetailRefreshGate job={JOB_RELATIONS} isAdminOrManager {...useJobDetailRefreshHolds()} />
      <h1>Auftrag</h1>
      <WorkLifecycleCard
        initialSnapshot={snapshot}
        targetLabel="Prüfauftrag"
        isManager
        office={{ work: OFFICE_WORK }}
      />
      <JobInstructionItemsCard
        jobId="job-1"
        initialItems={instructionSteps}
        isAdminOrManager
        currentUserActor={null}
      />
    </>
  );
}

const readOtherView = async () => {
  window.uiContractOtherViewReads = (window.uiContractOtherViewReads ?? 0) + 1;
  return { ok: true as const, data: true };
};

/** Several live hooks on one page still refresh it once, as on the project page. */
function LeadPage() {
  useLiveView<boolean>({ tables: ['jobs'], read: readOtherView, initialData: true });
  useRealtimeRouterRefresh({ tables: ['projects', 'job_instruction_items'] });
  useRealtimeRouterRefresh({ tables: ['work_leads'] });
  return <h1>Leitung</h1>;
}

function HandoverPage() {
  useRealtimeRouterRefresh({ tables: ['job_instruction_items'] });
  return <h1>Übergabe</h1>;
}

const PAGES = { Auftrag: JobPage, Leitung: LeadPage, Übergabe: HandoverPage };

function RunningRefresh({ answer }: { answer: Promise<void> | null }) {
  if (answer) use(answer);
  return null;
}

export function TickBackFixture() {
  const [visits, setVisits] = useState<Visit[]>(() => [visit(0, 'Übergabe')]);
  const [nextId, setNextId] = useState(1);
  const [refresh, setRefresh] = useState<Promise<void> | null>(null);
  useEffect(() => {
    // Called inside the router's transition, which stays pending until the refresh has answered.
    const start = () => {
      if (window.uiContractHoldRefresh) setRefresh(new Promise(() => undefined));
    };
    window.addEventListener(ROUTE_REFRESH_EVENT, start);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, start);
  }, []);
  // As in Next, a navigation discards the refresh that is still running.
  const open = (page: PageName) => {
    setRefresh(null);
    setVisits((current) => [...current, visit(nextId, page)]);
    setNextId(nextId + 1);
  };
  const back = () => {
    setRefresh(null);
    setVisits((current) => current.slice(0, -1));
  };
  return (
    <OpenDialogProvider>
      <RealtimeProvider>
        <BannerProvider>
          <Suspense>
            <RunningRefresh answer={refresh} />
          </Suspense>
          <nav aria-label="Seiten">
            <Button onClick={() => open('Auftrag')}>Auftrag öffnen</Button>
            <Button onClick={() => open('Leitung')}>Leitung öffnen</Button>
            <Button onClick={back}>Zurück</Button>
          </nav>
          {visits.slice(-(window.uiContractKeptPages ?? 3)).map(({ id, page, snapshot }) => {
            const Page = PAGES[page];
            return (
              <ContractVisit key={id} value={id}>
                <Activity mode={id === visits.at(-1)?.id ? 'visible' : 'hidden'}>
                  <Page snapshot={snapshot} />
                </Activity>
              </ContractVisit>
            );
          })}
        </BannerProvider>
      </RealtimeProvider>
    </OpenDialogProvider>
  );
}
