import { useState, useSyncExternalStore } from 'react';
import { MaintenanceCoverageFollowUpDialog } from '@/components/service/maintenance-coverage-follow-up-dialog';
import { MaintenanceCreateButtons } from '@/components/service/maintenance-create';
import { MaintenanceDueActionDialog } from '@/components/service/maintenance-due-action-dialog';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { useCreateAttemptKeys } from '@/hooks/use-payload-attempt-key';
import type {
  MaintenanceCatalogs,
  MaintenanceCoverageItem,
  MaintenanceDueItem,
  MaintenanceEvidenceOption,
} from '@/lib/maintenance/types';
import { holdWrite } from './held-write-boundary';
import { answerReads } from './background-read-boundaries';

type Owners = MaintenanceCatalogs['followUpOwners'];

const ACTOR_ID = '47400000-0000-4000-8000-000000000001';
const OWNERS: Owners = [
  { userId: '47400000-0000-4000-8000-000000000002', name: 'Bernd Beispiel' },
  { userId: ACTOR_ID, name: 'Erika Musterfrau' },
];
const EVIDENCE: MaintenanceEvidenceOption[] = [
  { revisionId: '47400000-0000-4000-8000-000000000051', title: 'Wartungsprotokoll', revisionNumber: 2 },
  { revisionId: '47400000-0000-4000-8000-000000000052', title: 'Messprotokoll', revisionNumber: 1 },
];
const due: MaintenanceDueItem = {
  id: '47400000-0000-4000-8000-000000000020',
  planId: '47400000-0000-4000-8000-000000000021',
  planNumber: 'WPL-2037-4',
  clientId: '47400000-0000-4000-8000-000000000022',
  clientName: 'Hausverwaltung Lindenhof GmbH',
  siteId: '47400000-0000-4000-8000-000000000023',
  siteName: 'Heizzentrale',
  dueDate: '2037-11-12',
  windowStartDate: '2037-10-29',
  windowEndDate: '2037-11-26',
  status: 'visit_created',
  jobId: '47400000-0000-4000-8000-000000000040',
  jobNumber: 'AUF-2037-42',
  planningOccurrenceId: null,
  scopeOutcome: null,
  completedOn: null,
  exceptionReason: null,
  version: 3,
  overdue: false,
  equipment: [],
  plannedDurationMinutes: 120,
};
const coverage: MaintenanceCoverageItem = {
  id: '47400000-0000-4000-8000-000000000030',
  coverageNumber: 'WV-2037-9',
  clientId: due.clientId,
  clientName: due.clientName,
  siteId: due.siteId,
  siteName: due.siteName,
  reference: null,
  description: null,
  status: 'active',
  validFrom: '2036-01-01',
  validUntil: '2037-12-31',
  noticeDate: null,
  renewalDate: null,
  reviewDueDate: null,
  operationalNote: 'Preise vor der Verlängerung prüfen',
  renewalSignal: 'unknown',
  runningPlanCount: 1,
  version: 1,
};

type EvidenceAnswer = 'options' | 'none' | 'fail';

declare global {
  interface Window {
    maintenanceDialogs: {
      /** Null: the catalog read failed. The spec sets it before it opens a dialog or answers a retry. */
      setOwners: (owners: 'loaded' | 'failed') => void;
      /** Answers the evidence read that waits. */
      answerEvidence: ((answer: EvidenceAnswer) => void) | null;
    };
  }
}

let owners: Owners | null = OWNERS;
const ownerListeners = new Set<() => void>();
window.maintenanceDialogs = {
  setOwners: (next) => {
    owners = next === 'loaded' ? OWNERS : null;
    for (const listener of ownerListeners) listener();
  },
  answerEvidence: null,
};
function subscribeOwners(listener: () => void) {
  ownerListeners.add(listener);
  return () => {
    ownerListeners.delete(listener);
  };
}

/** The `maintenance-evidence-options` background read, held until the spec answers it. */
async function readMaintenanceEvidenceContract() {
  const answer = await new Promise<EvidenceAnswer>((resolve) => {
    window.maintenanceDialogs.answerEvidence = resolve;
  });
  window.maintenanceDialogs.answerEvidence = null;
  if (answer === 'fail') return { success: false as const, error: 'load_failed' };
  return { success: true as const, options: answer === 'none' ? [] : EVIDENCE };
}

async function answerDueWrite(kind: string, input: unknown) {
  const refusal = await holdWrite(kind, input);
  if (refusal === 'lost_answer') throw new Error('Failed to fetch');
  return refusal ? { success: false as const, error: refusal } : { success: true as const };
}

// `@/lib/maintenance/actions`
export const createMaintenanceVisit = (input: unknown) => answerDueWrite('create-visit', input);
export const scheduleMaintenanceVisit = (input: unknown) => answerDueWrite('schedule-visit', input);
export const completeMaintenanceDueWork = (input: unknown) => answerDueWrite('complete-due', input);
export const recordMaintenanceVisitMissed = (input: unknown) => answerDueWrite('visit-missed', input);
export const linkMaintenanceServiceCase = (input: unknown) => answerDueWrite('link-service-case', input);
export const setMaintenanceDueException = (input: unknown) => answerDueWrite('due-exception', input);
export const createMaintenanceCoverage = (input: unknown) => answerDueWrite('create-coverage', input);
export const setMaintenancePlanCoverage = (input: unknown) => answerDueWrite('plan-coverage', input);
export const createMaintenancePlan = (input: unknown) => answerDueWrite('create-plan', input);
export const reviseMaintenancePlan = (input: unknown) => answerDueWrite('revise-plan', input);

// `@/lib/customer-relationships/actions`
export const createCustomerFollowUp = (clientId: string, input: unknown, attemptKey: string) =>
  answerDueWrite('create-follow-up', { clientId, input, attemptKey });

export function MaintenanceDialogContractFixture() {
  const [open, setOpen] = useState(false);
  const followUpAttempt = useCreateAttemptKeys();
  const currentOwners = useSyncExternalStore(subscribeOwners, () => owners);
  if (window.uiContractFixture === 'maintenance-create')
    return (
      <BannerProvider>
        <h1>Komponentenverträge</h1>
        <MaintenanceCreateButtons templates={[]} />
      </BannerProvider>
    );
  return (
    <BannerProvider>
      <h1>Komponentenverträge</h1>
      <Button onClick={() => setOpen(true)}>Dialog öffnen</Button>
      {window.uiContractFixture === 'maintenance-follow-up' ? (
        open && (
          <MaintenanceCoverageFollowUpDialog
            open
            attempt={followUpAttempt}
            onOpenChange={setOpen}
            coverage={coverage}
            currentActorId={ACTOR_ID}
            owners={currentOwners}
          />
        )
      ) : (
        <MaintenanceDueActionDialog
          open={open}
          onOpenChange={setOpen}
          due={due}
          defaultAction="complete"
          plannedDurationMinutes={due.plannedDurationMinutes}
          currentActorId={ACTOR_ID}
          owners={currentOwners}
        />
      )}
    </BannerProvider>
  );
}

answerReads({
  'maintenance-evidence-options': () => readMaintenanceEvidenceContract(),
});
