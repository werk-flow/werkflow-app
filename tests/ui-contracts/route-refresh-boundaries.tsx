import { type ReactNode, Suspense, use, useEffect, useState } from 'react';
import { BannerProvider } from '@/components/ui/banner';
import { JobInstructionItemsCard } from '@/components/auftraege/instructions/job-instruction-items-card';
import { instructionSteps, stepsWith, type StepChanges } from './instruction-service-boundaries';
import { MaterialPlanHost } from './material-plan-fixture';
import { OpenDialogProvider } from '@/components/ui/open-dialog-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from '@/components/ui/dialog';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import {
  JobDetailRefreshGate,
  useJobDetailRefreshHolds,
} from '@/components/auftraege/job-detail/use-job-detail-refresh-gate';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { ownWrites } from '@/lib/realtime/own-writes';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

declare global {
  interface Window {
    routeRefreshContract: {
      complete: (index: number, value: string) => void;
      /** Starts a save of this tab that answers when `finishSave` is called. */
      startSave: () => void;
      finishSave: (result: unknown) => void;
    };
    /** Renders the job page again with the steps as the server has them now. */
    uiContractRenderSteps?: (changes: StepChanges) => void;
  }
}
function Result({ value }: { value: Promise<string> | null }): React.JSX.Element {
  return <output aria-label="Serverstand">{value ? use(value) : 'vorher'}</output>;
}
function Reader(): React.JSX.Element {
  const [value, setValue] = useState<Promise<string> | null>(null);
  const [enabled, setEnabled] = useState(true);
  const scheduleRefresh = useRealtimeRouterRefresh({ tables: ['clients'], enabled });
  useEffect(() => {
    const completions: Array<(value: string) => void> = [];
    let answerSave: ((result: unknown) => void) | null = null;
    window.routeRefreshContract = {
      complete: (index, result) => {
        const settle = completions[index];
        if (!settle) throw new Error(`no pending route refresh read ${index}`);
        settle(result);
      },
      startSave: () => {
        void ownWrites.track(new Promise((resolve) => (answerSave = resolve)));
      },
      finishSave: (result) => {
        if (!answerSave) throw new Error('no running save');
        answerSave(result);
      },
    };
    const read = (): void => {
      setValue(new Promise<string>((resolve) => completions.push(resolve)));
    };
    window.addEventListener(ROUTE_REFRESH_EVENT, read);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, read);
  }, []);
  return (
    <>
      <button onClick={() => setEnabled((current) => !current)}>
        {enabled ? 'Aktualisierung pausieren' : 'Aktualisierung fortsetzen'}
      </button>
      {/* Typing here holds the route refresh (lib/ui/interaction-hold.ts). */}
      <Input aria-label="Notiz" />
      <Dialog>
        <DialogTrigger asChild>
          <Button>Dialog öffnen</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>Aktualisierung zurückhalten</DialogTitle>
          <DialogDescription>Die Frist darf den geöffneten Dialog nicht unterbrechen.</DialogDescription>
          <Button onClick={() => scheduleRefresh()}>Frist erreicht</Button>
          <DialogClose asChild>
            <Button>Dialog schließen</Button>
          </DialogClose>
        </DialogContent>
      </Dialog>
      <Suspense fallback={<p>Lädt</p>}>
        <Result value={value} />
      </Suspense>
    </>
  );
}
export function RouteRefreshFixture(): React.JSX.Element {
  return (
    <OpenDialogProvider>
      <RealtimeProvider>
        <Reader />
      </RealtimeProvider>
    </OpenDialogProvider>
  );
}

const OFFICE_JOB = { clientId: 'client-1', siteId: 'site-1', contactId: 'contact-1' };
/** The office's job page with the steps its server render brought. */
export function OfficeJobPage({
  steps,
  children,
}: {
  steps: typeof instructionSteps;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <BannerProvider>
      <JobDetailRefreshGate job={OFFICE_JOB} isAdminOrManager {...useJobDetailRefreshHolds()} />
      <h1>Auftrag im Büro</h1>
      {children}
      <JobInstructionItemsCard jobId="job-1" initialItems={steps} isAdminOrManager currentUserActor={null} />
      <MaterialPlanHost />
    </BannerProvider>
  );
}
function OfficeJob({ children }: { children?: ReactNode }): React.JSX.Element {
  const [steps, setSteps] = useState(instructionSteps);
  useEffect(() => {
    window.uiContractRenderSteps = (changes) => setSteps(stepsWith(changes));
  }, []);
  return <OfficeJobPage steps={steps}>{children}</OfficeJobPage>;
}
export function OfficeJobRefreshFixture({ children }: { children?: ReactNode }): React.JSX.Element {
  return (
    <OpenDialogProvider>
      <RealtimeProvider>
        <OfficeJob>{children}</OfficeJob>
      </RealtimeProvider>
    </OpenDialogProvider>
  );
}
