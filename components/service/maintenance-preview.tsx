import type { ReactElement } from 'react';

import { ListPreview } from '@/components/shared/list-rows';
import { maintenanceContractHref } from '@/lib/maintenance/contract-page';
import type { MaintenanceDueItem, MaintenancePlanItem, MaintenanceWorkspace } from '@/lib/maintenance/types';
import { formatDuration } from '@/lib/time-tracking/helpers';
import { duePill, equipmentNames, OverdueMarker } from './maintenance-due-list';
import type { MaintenanceTab } from './maintenance-list-frame';
import { ALL_SITES, coveragePill, type MaintenanceCoverage } from './maintenance-lists';
import { planFacts, planPill } from './maintenance-plan-cards';
import { formatMaintenanceDate } from './maintenance-rows';
import { PreviewFacts, PreviewSite } from './service-list-frame';

/** The rows of a tab a preview can show. A visit to settle already shows everything in its row. */
export function maintenancePreviewRows(
  workspace: MaintenanceWorkspace,
  tab: MaintenanceTab,
): readonly { id: string }[] {
  switch (tab) {
    case 'due':
      return workspace.dueWork;
    case 'plans':
      return workspace.plans;
    case 'coverages':
      return workspace.coverages;
    case 'billing':
      return [];
  }
}

type PreviewProps<Item> = { item: Item; onClose: () => void };

function DuePreview({ item, onClose }: PreviewProps<MaintenanceDueItem>): ReactElement {
  return (
    <ListPreview
      number={item.planNumber}
      title={formatMaintenanceDate(item.dueDate)}
      onClose={onClose}
      meta={
        <>
          {duePill(item)}
          {item.overdue && <OverdueMarker />}
        </>
      }
      facts={<PreviewSite clientName={item.clientName} siteName={item.siteName} siteAddress="" />}
    >
      <PreviewFacts
        facts={[
          {
            id: 'window',
            label: 'Wartungsfenster',
            value: `${formatMaintenanceDate(item.windowStartDate)} – ${formatMaintenanceDate(item.windowEndDate)}`,
          },
          { id: 'duration', label: 'Dauer', value: formatDuration(item.plannedDurationMinutes) },
          ...(item.jobNumber ? [{ id: 'job', label: 'Auftrag', value: item.jobNumber }] : []),
          { id: 'equipment', label: 'Anlagen', value: equipmentNames(item) },
        ]}
      />
    </ListPreview>
  );
}

function PlanPreview({ item, onClose }: PreviewProps<MaintenancePlanItem>): ReactElement {
  return (
    <ListPreview
      title={item.planNumber}
      onClose={onClose}
      meta={planPill(item)}
      facts={<PreviewSite clientName={item.clientName} siteName={item.siteName} siteAddress="" />}
    >
      <PreviewFacts facts={planFacts(item).map(([label, value]) => ({ id: label, label, value }))} />
    </ListPreview>
  );
}

function CoveragePreview({ item, onClose }: PreviewProps<MaintenanceCoverage>): ReactElement {
  const facts = {
    'Vertragsnummer im Altsystem': item.reference,
    'Gültig ab': formatMaintenanceDate(item.validFrom),
    'Gültig bis': formatMaintenanceDate(item.validUntil),
    'Kündigungsfrist prüfen am': formatMaintenanceDate(item.noticeDate),
    Verlängerung: formatMaintenanceDate(item.renewalDate),
    'Interne Wiedervorlage': formatMaintenanceDate(item.reviewDueDate),
    Beschreibung: item.description,
    'Interne Notiz': item.operationalNote,
  };
  return (
    <ListPreview
      title={item.coverageNumber}
      href={maintenanceContractHref(item.coverageNumber)}
      onClose={onClose}
      meta={coveragePill(item)}
      facts={
        <PreviewSite clientName={item.clientName} siteName={item.siteName ?? ALL_SITES} siteAddress="" />
      }
    >
      <PreviewFacts
        facts={Object.entries(facts).flatMap(([label, value]) =>
          value ? [{ id: label, label, value }] : [],
        )}
      />
    </ListPreview>
  );
}

/** The chosen row in full beside its list. Only a contract has a page of its own to open. */
export function MaintenancePreview({
  workspace,
  id,
  onClose,
}: {
  workspace: MaintenanceWorkspace;
  id: string;
  onClose: () => void;
}): ReactElement | null {
  const due = workspace.dueWork.find((item) => item.id === id);
  if (due) return <DuePreview item={due} onClose={onClose} />;
  const plan = workspace.plans.find((item) => item.id === id);
  if (plan) return <PlanPreview item={plan} onClose={onClose} />;
  const coverage = workspace.coverages.find((item) => item.id === id);
  return coverage ? <CoveragePreview item={coverage} onClose={onClose} /> : null;
}
