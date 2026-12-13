'use client';

import { EmptyState } from '@/components/ui/empty-state';
import type { ReactElement } from 'react';
import { ClipboardList, FileCheck2, Pencil } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import { MAINTENANCE_PLAN_STATUS_LABELS, type MaintenancePlanItem } from '@/lib/maintenance/types';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { formatMaintenanceDate } from './maintenance-lists';
import type { MaintenancePlanPendingDraft } from './maintenance-plan-dialog';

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

function MaintenancePendingPlanCard({ draft }: { draft: MaintenancePlanPendingDraft }): ReactElement {
  return (
    <section
      {...unconfirmedMarker(true)}
      role="status"
      aria-label="Wird gespeichert"
      data-pending-row=""
      className="rounded-lg border p-4 opacity-70 shadow-xs"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-semibold">
            <InlinePending active />
            Wartungsplan wird gespeichert
          </h2>
          <p className="mt-0.5 truncate text-sm text-muted-foreground">
            {draft.clientName} · {draft.siteName}
          </p>
        </div>
        <span className="rounded-md bg-muted px-2 py-1 text-xs font-medium">
          {MAINTENANCE_PLAN_STATUS_LABELS[draft.status]}
        </span>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Arbeitsvorlage</dt>
          <dd>{draft.templateName}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Rhythmus</dt>
          <dd>Alle {draft.intervalMonths} Monate</dd>
        </div>
      </dl>
    </section>
  );
}

function MaintenancePlanFacts({ plan }: { plan: MaintenancePlanItem }): ReactElement {
  return (
    <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm wrap-anywhere">
      <div>
        <dt className="text-xs text-muted-foreground">Arbeitsvorlage</dt>
        <dd>
          {plan.templateName} · Rev. {plan.revisionNumber}
        </dd>
      </div>
      <div>
        <dt className="text-xs text-muted-foreground">Rhythmus</dt>
        <dd>Alle {plan.intervalMonths} Monate</dd>
      </div>
      <div>
        <dt className="text-xs text-muted-foreground">Nächste Fälligkeit</dt>
        <dd>{formatMaintenanceDate(plan.nextDueDate)}</dd>
      </div>
      <div>
        <dt className="text-xs text-muted-foreground">Offene Fälligkeiten</dt>
        <dd>{plan.openDueCount}</dd>
      </div>
      <div className="col-span-2">
        <dt className="text-xs text-muted-foreground">Wartungsvertrag</dt>
        <dd>{plan.coverageNumber ?? 'Nicht zugeordnet'}</dd>
      </div>
      <div className="col-span-2">
        <dt className="text-xs text-muted-foreground">Anlagen</dt>
        <dd>{plan.equipment.map((item) => `${item.equipmentNumber} · ${item.name}`).join(', ')}</dd>
      </div>
    </dl>
  );
}

/** The plan's next steps for its status, held while its last action settles. */
function MaintenancePlanCardActions({
  plan,
  isBusy,
  onEditClick,
  onContractClick,
  onActionClick,
}: PlanCardHandlers & { plan: MaintenancePlanItem }): ReactElement {
  return (
    <fieldset disabled={isBusy(plan.id)} className="mt-4 flex flex-wrap gap-2 border-t pt-3">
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
        <Button type="button" size="sm" onClick={() => onActionClick({ plan, toStatus: 'active' })}>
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
        <Button type="button" size="sm" onClick={() => onActionClick({ plan, toStatus: 'active' })}>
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
    </fieldset>
  );
}

function MaintenancePlanCard({
  plan,
  ...handlers
}: PlanCardHandlers & { plan: MaintenancePlanItem }): ReactElement {
  return (
    <section data-testid="maintenance-plan-card" className="min-w-0 rounded-lg border p-4 shadow-xs">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate font-semibold">{plan.planNumber}</h2>
          <p className="mt-0.5 truncate text-sm text-muted-foreground">
            {plan.clientName} · {plan.siteName}
          </p>
        </div>
        <span className="flex shrink-0 items-center gap-2">
          <InlinePending active={handlers.isBusy(plan.id)} label="Änderungen werden übernommen" />
          <span className="rounded-md bg-muted px-2 py-1 text-xs font-medium">
            {plan.archivedAt ? 'Archiviert' : MAINTENANCE_PLAN_STATUS_LABELS[plan.status]}
          </span>
        </span>
      </div>
      <MaintenancePlanFacts plan={plan} />
      <MaintenancePlanCardActions plan={plan} {...handlers} />
    </section>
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
}: {
  plans: MaintenancePlanItem[];
  /** False while the organization has no plan at all, whatever the search. */
  hasAnyPlan: boolean;
  onResetSearch: () => void;
  pendingPlans: MaintenancePlanPendingDraft[];
} & PlanCardHandlers): ReactElement {
  if (plans.length === 0 && pendingPlans.length === 0 && hasAnyPlan) {
    return (
      <EmptyState
        icon={ClipboardList}
        title="Keine Wartungspläne gefunden"
        reason="Zu deiner Suche gibt es auf dieser Seite keinen Wartungsplan."
        resetLabel="Suche leeren"
        onReset={onResetSearch}
      />
    );
  }
  return plans.length === 0 && pendingPlans.length === 0 ? (
    <EmptyState
      icon={ClipboardList}
      title="Noch keine Wartungspläne"
      reason="Ein Plan sagt, welche Anlage wann gewartet wird, und erzeugt daraus die Fälligkeiten."
      nextStep="Lege den ersten aus Kunde, Einsatzort, Anlagen und einer veröffentlichten Arbeitsvorlage an."
    />
  ) : (
    <div className="grid gap-3 lg:grid-cols-2">
      {pendingPlans.map((draft) => (
        <MaintenancePendingPlanCard key={draft.id} draft={draft} />
      ))}
      {plans.map((plan) => (
        <MaintenancePlanCard
          key={plan.id}
          plan={plan}
          isBusy={isBusy}
          onEditClick={onEditClick}
          onContractClick={onContractClick}
          onActionClick={onActionClick}
        />
      ))}
    </div>
  );
}
