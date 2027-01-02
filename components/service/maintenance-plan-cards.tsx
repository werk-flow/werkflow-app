'use client';

import type { ReactElement, ReactNode } from 'react';
import { FileCheck2, Pencil } from 'lucide-react';

import { PreviewOpener } from '@/components/shared/list-preview';
import { ListResultRow } from '@/components/shared/list-rows';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { InlinePending } from '@/components/ui/inline-pending';
import { MAINTENANCE_PLAN_STATUS_LABELS, type MaintenancePlanItem } from '@/lib/maintenance/types';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import type { MaintenancePlanPendingDraft } from './maintenance-plan-dialog';
import {
  formatMaintenanceDate,
  PREVIEW_OPENER,
  RecordText,
  type MaintenanceRowPreview,
} from './maintenance-rows';

export type PlanAction = {
  plan: MaintenancePlanItem;
  toStatus?: 'active' | 'suspended' | 'terminated';
  archived?: boolean;
};

type PlanCardHandlers = {
  isBusy: (id: string) => boolean;
  onEditClick: (plan: MaintenancePlanItem) => void;
  onContractClick: (plan: MaintenancePlanItem) => void;
  onActionClick: (action: PlanAction) => void;
};

/** On a wide screen the row beside its preview carries the mark and the inset of an open table row. */
const PLAN_ROW = '2xl:px-3 data-[state=open]:bg-hover';

type PlanFact = [term: string, value: ReactNode, wide?: 'wide'];

/** One plan at every width: number and state, customer and site, then the facts and the next steps. */
function PlanRow({
  title,
  state,
  scope,
  facts,
  pending = false,
  children,
}: {
  title: ReactNode;
  state: ReactNode;
  scope: string;
  facts: readonly PlanFact[];
  pending?: boolean;
  children?: ReactNode;
}): ReactElement {
  return (
    <>
      <ListResultRow
        pending={pending}
        title={title}
        status={state}
        meta={<span className="min-w-0 wrap-anywhere">{scope}</span>}
      />
      <div className="space-y-3 py-3.5 pt-0">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-action wrap-anywhere @3xl/maintenance:grid-cols-4">
          {facts.map(([term, value, wide]) => (
            <div key={term} className={wide && 'col-span-2'}>
              <dt className="text-xs text-muted-foreground">{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {children}
      </div>
    </>
  );
}

function PendingPlanRow({ draft }: { draft: MaintenancePlanPendingDraft }): ReactElement {
  return (
    <div data-pending-row="" className={PLAN_ROW} {...unconfirmedMarker(true)}>
      <PlanRow
        pending
        title="Wartungsplan wird gespeichert"
        state={
          <StatusPill domain="maintenancePlan" state={draft.status}>
            {MAINTENANCE_PLAN_STATUS_LABELS[draft.status]}
          </StatusPill>
        }
        scope={`${draft.clientName} · ${draft.siteName}`}
        facts={[
          ['Arbeitsvorlage', draft.templateName],
          ['Rhythmus', `Alle ${draft.intervalMonths} Monate`],
        ]}
      />
    </div>
  );
}

export const planPill = (plan: MaintenancePlanItem): ReactElement => (
  <StatusPill domain="maintenancePlan" state={plan.archivedAt ? 'archived' : plan.status}>
    {plan.archivedAt ? 'Archiviert' : MAINTENANCE_PLAN_STATUS_LABELS[plan.status]}
  </StatusPill>
);

export const planFacts = (plan: MaintenancePlanItem): readonly PlanFact[] => [
  ['Arbeitsvorlage', `${plan.templateName} · Rev. ${plan.revisionNumber}`],
  ['Rhythmus', `Alle ${plan.intervalMonths} Monate`],
  ['Nächste Fälligkeit', formatMaintenanceDate(plan.nextDueDate)],
  ['Offene Fälligkeiten', plan.openDueCount],
  ['Wartungsvertrag', plan.coverageNumber ?? 'Nicht zugeordnet', 'wide'],
  [
    'Anlagen',
    <RecordText key="equipment">
      {plan.equipment.map((item) => `${item.equipmentNumber} · ${item.name}`).join(', ')}
    </RecordText>,
    'wide',
  ],
];

/** The plan's next steps for its status, held while its last action settles. */
function MaintenancePlanCardActions({
  plan,
  isBusy,
  onEditClick,
  onContractClick,
  onActionClick,
}: PlanCardHandlers & { plan: MaintenancePlanItem }): ReactElement {
  return (
    <fieldset disabled={isBusy(plan.id)} className="flex min-w-0 flex-wrap items-center gap-2">
      {!plan.archivedAt && plan.status !== 'terminated' && (
        <>
          <Button type="button" size="sm" variant="outline" onClick={() => onEditClick(plan)}>
            <Pencil className="size-3.5" />
            Überarbeiten
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => onContractClick(plan)}>
            <FileCheck2 className="size-3.5" />
            Vertrag zuordnen
          </Button>
        </>
      )}
      {plan.status === 'draft' && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onActionClick({ plan, toStatus: 'active' })}
        >
          Aktivieren
        </Button>
      )}
      {plan.status === 'active' && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onActionClick({ plan, toStatus: 'suspended' })}
        >
          Pausieren
        </Button>
      )}
      {plan.status === 'suspended' && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onActionClick({ plan, toStatus: 'active' })}
        >
          Fortsetzen
        </Button>
      )}
      {plan.status !== 'terminated' && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => onActionClick({ plan, toStatus: 'terminated' })}
        >
          Beenden
        </Button>
      )}
      {plan.status === 'terminated' && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onActionClick({ plan, archived: !plan.archivedAt })}
        >
          {plan.archivedAt ? 'Wiederherstellen' : 'Archivieren'}
        </Button>
      )}
      <InlinePending active={isBusy(plan.id)} label="Änderungen werden übernommen" />
    </fieldset>
  );
}

function MaintenancePlanCard({
  plan,
  preview,
  ...handlers
}: PlanCardHandlers & { plan: MaintenancePlanItem; preview: MaintenanceRowPreview }): ReactElement {
  return (
    <div
      data-testid="maintenance-plan-card"
      data-state={preview.current?.id === plan.id ? 'open' : undefined}
      className={PLAN_ROW}
    >
      <PlanRow
        title={
          <PreviewOpener className={PREVIEW_OPENER} entry={plan} label={plan.planNumber} preview={preview}>
            {plan.planNumber}
          </PreviewOpener>
        }
        state={planPill(plan)}
        scope={`${plan.clientName} · ${plan.siteName}`}
        facts={planFacts(plan)}
      >
        <MaintenancePlanCardActions plan={plan} {...handlers} />
      </PlanRow>
    </div>
  );
}

export function MaintenancePlanCards({
  plans,
  hasAnyPlan,
  onResetSearch,
  pendingPlans,
  isBusy,
  onEditClick,
  onContractClick,
  onActionClick,
  onCreate,
  preview,
}: {
  plans: MaintenancePlanItem[];
  /** False while the organization has no plan at all, whatever the search. */
  hasAnyPlan: boolean;
  onResetSearch: () => void;
  pendingPlans: MaintenancePlanPendingDraft[];
  onCreate: () => void;
  preview: MaintenanceRowPreview;
} & PlanCardHandlers): ReactElement {
  if (plans.length === 0 && pendingPlans.length === 0 && hasAnyPlan) {
    return (
      <EmptyState
        title="Keine Wartungspläne gefunden"
        reason="Zu deiner Suche gibt es auf dieser Seite keinen Wartungsplan."
        resetLabel="Suche leeren"
        onReset={onResetSearch}
      />
    );
  }
  return plans.length === 0 && pendingPlans.length === 0 ? (
    <EmptyState
      title="Noch keine Wartungspläne"
      reason="Ein Plan sagt, welche Anlage wann gewartet wird, und erzeugt daraus die Fälligkeiten."
      action={
        <Button variant="outline" onClick={onCreate}>
          Ersten Wartungsplan anlegen
        </Button>
      }
    />
  ) : (
    <div className="@container/maintenance">
      <div className="divide-y">
        {pendingPlans.map((draft) => (
          <PendingPlanRow key={draft.id} draft={draft} />
        ))}
        {plans.map((plan) => (
          <MaintenancePlanCard
            key={plan.id}
            plan={plan}
            preview={preview}
            isBusy={isBusy}
            onEditClick={onEditClick}
            onContractClick={onContractClick}
            onActionClick={onActionClick}
          />
        ))}
      </div>
    </div>
  );
}
