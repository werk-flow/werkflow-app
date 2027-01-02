import { MaintenanceDueList, MaintenanceDueListSkeleton } from '@/components/service/maintenance-due-list';
import { MaintenanceCoverageList } from '@/components/service/maintenance-lists';
import { MaintenancePlanCards } from '@/components/service/maintenance-plan-cards';
import type {
  MaintenanceCoverageItem,
  MaintenanceDueItem,
  MaintenancePlanItem,
} from '@/lib/maintenance/types';
import { useRowPreview } from '@/components/shared/list-preview';
import { useState } from 'react';

const id = (last: number) => `47500000-0000-4000-8000-${String(last).padStart(12, '0')}`;
const CLIENT = { clientId: id(1), clientName: 'Wohnungsbaugenossenschaft Lindenhof-Süd eG' };
const SITE = { siteId: id(2), siteName: 'Heizzentrale Lindenhof, Haus 12 bis 18' };
const EQUIPMENT = [
  { id: id(3), equipmentNumber: 'ANL-2037-1048', name: 'Gas-Brennwertkessel Kaskade' },
  { id: id(4), equipmentNumber: 'ANL-2037-1049', name: 'Trinkwassererwärmer' },
];

const due: MaintenanceDueItem = {
  id: id(10),
  planId: id(20),
  planNumber: 'WPL-2037-1042',
  ...CLIENT,
  ...SITE,
  dueDate: '2037-11-12',
  windowStartDate: '2037-10-29',
  windowEndDate: '2037-11-26',
  status: 'open',
  jobId: null,
  jobNumber: null,
  hasScheduledVisit: false,
  jobParked: false,
  scopeOutcome: null,
  completedOn: null,
  exceptionReason: null,
  version: 1,
  overdue: true,
  equipment: EQUIPMENT,
  plannedDurationMinutes: 120,
};
export const DUE: MaintenanceDueItem[] = [
  due,
  {
    ...due,
    id: id(11),
    dueDate: '2037-12-03',
    status: 'visit_created',
    jobId: id(12),
    jobNumber: 'AUF-2037-10042',
    overdue: false,
  },
  {
    ...due,
    id: id(13),
    dueDate: '2037-12-10',
    status: 'visit_created',
    jobId: id(14),
    jobNumber: 'AUF-2037-10043',
    hasScheduledVisit: true,
    overdue: false,
  },
  {
    ...due,
    id: id(15),
    dueDate: '2037-12-17',
    status: 'visit_created',
    jobId: id(16),
    jobNumber: 'AUF-2037-10044',
    jobParked: true,
    overdue: false,
  },
];

const plan: MaintenancePlanItem = {
  id: id(20),
  planNumber: 'WPL-2037-1042',
  ...CLIENT,
  ...SITE,
  maintenanceCoverageId: id(30),
  coverageNumber: 'WV-2037-1009',
  status: 'active',
  version: 1,
  archivedAt: null,
  generationThroughDate: null,
  revisionId: id(21),
  revisionNumber: 3,
  templateVersionId: id(22),
  templateName: 'Jahreswartung Gas-Brennwertkessel',
  effectiveFromDate: '2037-01-01',
  firstDueDate: '2037-11-12',
  intervalMonths: 12,
  dueWindowBeforeDays: 14,
  dueWindowAfterDays: 14,
  plannedDurationMinutes: 120,
  nextDueBasis: 'planned_due_date',
  operationalInstructions: null,
  overlapReason: null,
  equipment: EQUIPMENT,
  openDueCount: 2,
  nextDueDate: '2037-11-12',
};
export const PLANS: MaintenancePlanItem[] = [
  plan,
  { ...plan, id: id(23), planNumber: 'WPL-2037-1043', status: 'draft', coverageNumber: null },
  { ...plan, id: id(24), planNumber: 'WPL-2037-1044', status: 'suspended' },
  { ...plan, id: id(25), planNumber: 'WPL-2037-1045', status: 'terminated', nextDueDate: null },
];

const coverage: MaintenanceCoverageItem = {
  id: id(30),
  coverageNumber: 'WV-2037-1009',
  ...CLIENT,
  ...SITE,
  reference: 'Rahmenvertrag Heizung und Trinkwasser',
  description: null,
  status: 'active',
  validFrom: '2036-01-01',
  validUntil: '2037-12-31',
  noticeDate: null,
  renewalDate: null,
  reviewDueDate: '2037-09-30',
  operationalNote: null,
  renewalSignal: 'due_soon',
  runningPlanCount: 2,
  version: 1,
};
export const COVERAGES: MaintenanceCoverageItem[] = [
  coverage,
  {
    ...coverage,
    id: id(31),
    coverageNumber: 'WV-2037-1010',
    siteId: null,
    siteName: null,
    reference: null,
    status: 'suspended',
    reviewDueDate: null,
    renewalSignal: 'unknown',
    runningPlanCount: 0,
  },
];

const nothing = () => {};

/** The three lists of the Wartung page with long names and numbers, one row busy and one of each being saved. */
export function MaintenanceListsContractFixture() {
  const [loaded, setLoaded] = useState(false);
  const preview = useRowPreview<{ id: string }>(null, (item) => item.id, 'lists');
  const isBusy = (row: string) => row === DUE[2]?.id;
  return (
    <main className="p-4">
      <h1>Komponentenverträge</h1>
      <button type="button" onClick={() => setLoaded(true)}>
        Laden
      </button>
      <section aria-label="Fälligkeiten">
        {loaded ? (
          <MaintenanceDueList
            openDue={DUE}
            hasAnyDue
            overdueOnly={false}
            onResetFilters={nothing}
            onOpenPlans={nothing}
            isBusy={isBusy}
            onDueActionClick={nothing}
            preview={preview}
          />
        ) : (
          <MaintenanceDueListSkeleton />
        )}
      </section>
      <section aria-label="Pläne">
        <MaintenancePlanCards
          plans={PLANS}
          hasAnyPlan
          onResetSearch={nothing}
          pendingPlans={[
            {
              kind: 'plan',
              id: id(26),
              clientName: CLIENT.clientName,
              siteName: SITE.siteName,
              templateName: plan.templateName,
              intervalMonths: 6,
              status: 'draft',
            },
          ]}
          onCreate={nothing}
          isBusy={isBusy}
          onEditClick={nothing}
          onContractClick={nothing}
          onActionClick={nothing}
          preview={preview}
        />
      </section>
      <section aria-label="Verträge">
        <MaintenanceCoverageList
          coverages={COVERAGES}
          hasAnyCoverage
          onResetSearch={nothing}
          pendingCoverages={[
            {
              kind: 'coverage',
              id: id(32),
              clientName: CLIENT.clientName,
              siteName: null,
              reference: coverage.reference,
            },
          ]}
          onFollowUpClick={nothing}
          onDocumentsClick={nothing}
          onCreate={nothing}
          preview={preview}
        />
      </section>
    </main>
  );
}
