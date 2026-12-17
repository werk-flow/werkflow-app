'use client';

import { Fragment, useState, type ReactNode } from 'react';
import { useOrganization } from '@/components/organization/organization-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { useRouter } from 'next/navigation';
import { InlinePending } from '@/components/ui/inline-pending';
import { Button } from '@/components/ui/button';
import { ListRow } from '@/components/ui/list-row';
import { EmptyState } from '@/components/ui/empty-state';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { useBanner } from '@/components/ui/banner';
import { StaleRegion } from '@/components/shared/stale-region';
import { ListPagination } from '@/components/shared/list-pagination';
import { MAINTENANCE_SCOPE_OUTCOME_LABELS } from '@/lib/maintenance/types';
import type { MaintenanceBillingRow } from '@/lib/maintenance/billing-types';
import { formatGermanDate, formatBerlinDateTime } from '@/lib/utils';
import { MaintenanceBillingDialog, type BillingTarget } from './maintenance-billing-dialog';
import type { useMaintenanceBilling } from './use-maintenance-billing';

export type BillingView = ReturnType<typeof useMaintenanceBilling>;

/** A role change removes the office reader and its retained page, including open dialogs. */
export function MaintenanceOfficeBoundary({ children }: { children: ReactNode }) {
  const { activeOrg, refreshMemberships } = useOrganization();
  if (!activeOrg || !canDoOfficeWork(activeOrg.role))
    return <SectionError title="Du hast keinen Zugriff auf die Wartung" onRetry={refreshMemberships} />;
  return <Fragment key={activeOrg.orgId}>{children}</Fragment>;
}

type BillingRowProps = {
  row: MaintenanceBillingRow;
  onAction: (target: BillingTarget) => void;
  unconfirmed?: boolean;
};

function BillingSettlement({ row, onAction }: Omit<BillingRowProps, 'unconfirmed'>) {
  return (
    <>
      {row.werkflow_invoice_number && (
        <p className="text-sm break-words max-w-full">Rechnung {row.werkflow_invoice_number}</p>
      )}
      {row.decision_id && (
        <p className="text-sm break-words max-w-full">
          {row.decision_kind === 'in_sykasoft_abgerechnet'
            ? `In Sykasoft abgerechnet${row.sykasoft_number ? ` · ${row.sykasoft_number}` : ''} · ${formatGermanDate(row.billing_day, { empty: 'Nicht erfasst' })}`
            : `Nicht abzurechnen · ${row.reason}`}
        </p>
      )}
      {row.decided_at && (
        <p className="min-w-0 max-w-full break-words text-xs text-muted-foreground">
          {row.actor_name || 'Unbekannte Person'} · {formatBerlinDateTime(row.decided_at)}
        </p>
      )}
      {row.decision_id && (
        <Button size="sm" variant="outline" onClick={() => onAction({ row, kind: 'reversal' })}>
          Zurücknehmen
        </Button>
      )}
    </>
  );
}

function BillingRow({ row, onAction, unconfirmed = false }: BillingRowProps) {
  return (
    <ListRow unconfirmed={unconfirmed} rowId={row.job_id} className="items-start flex-col gap-2">
      <div className="flex w-full min-w-0 flex-wrap items-baseline justify-between gap-2">
        <p className="min-w-0 max-w-full break-words font-medium">
          {row.job_number} · {formatGermanDate(row.visit_day)}
        </p>
        <InlinePending active={unconfirmed} />
        <p className="min-w-0 max-w-full break-words text-sm">
          {row.client_name} · {row.site_name}
        </p>
      </div>
      <p className="text-sm break-words max-w-full">
        {row.equipment || 'Anlage nicht erfasst'} · {row.plans}
      </p>
      <p className="text-sm text-muted-foreground">
        {row.outcomes.map((outcome) => MAINTENANCE_SCOPE_OUTCOME_LABELS[outcome]).join(', ')} · Servicebericht{' '}
        {row.has_report ? 'abgelegt' : 'noch nicht abgelegt'}
      </p>
      {row.settled ? (
        <BillingSettlement row={row} onAction={onAction} />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => onAction({ row, kind: 'in_sykasoft_abgerechnet' })}
          >
            In Sykasoft abgerechnet
          </Button>
          <Button size="sm" variant="outline" onClick={() => onAction({ row, kind: 'nicht_abzurechnen' })}>
            Nicht abrechnen
          </Button>
        </div>
      )}
    </ListRow>
  );
}

function BillingReadState({ live }: Pick<BillingView, 'live'>) {
  if (live.isLoading)
    return (
      <div className="space-y-2">
        {[0, 1, 2].map((key) => (
          <Skeleton key={key} className="h-36 w-full" />
        ))}
      </div>
    );
  return (
    <SectionError
      title={
        live.data === null
          ? 'Du hast keinen Zugriff auf die Abrechnung.'
          : 'Die Abrechnung konnte nicht geladen werden.'
      }
      onRetry={live.replace}
    />
  );
}

export function MaintenanceBilling({
  view,
  onClearSearch,
}: {
  view: BillingView;
  onClearSearch: () => void;
}) {
  if (!view.live.data) return <BillingReadState live={view.live} />;
  return <MaintenanceBillingContent view={view} onClearSearch={onClearSearch} />;
}

function discardRefusedBillingPage(
  view: BillingView,
  jobId: string,
  showBanner: ReturnType<typeof useBanner>['showBanner'],
) {
  view.rows.revert(jobId, 'Die Entscheidung wurde abgelehnt. Lade die Abrechnung neu.', (message) =>
    showBanner({ message, variant: 'error' }),
  );
  view.live.invalidate();
  view.live.setData(() => null);
  void view.live.refresh();
}

/** A search without a match clears; the settled view points to the open one; an empty open view is done. */
function BillingEmpty({
  searched,
  settled,
  onClearSearch,
}: {
  searched: boolean;
  settled: boolean;
  onClearSearch: () => void;
}) {
  const title = 'Keine Wartungsbesuche gefunden';
  if (searched)
    return (
      <EmptyState
        title={title}
        reason="Zu deiner Suche passt kein abgeschlossener Wartungsbesuch."
        resetLabel="Suche leeren"
        onReset={onClearSearch}
      />
    );
  if (settled)
    return (
      <EmptyState
        title={title}
        reason="Du hast noch keinen Wartungsbesuch abgerechnet."
        nextStep="Unter „Offen“ stehen die Besuche, die auf ihre Abrechnung warten."
      />
    );
  return <EmptyState title={title} reason="Jeder abgeschlossene Wartungsbesuch ist abgerechnet." done />;
}

function BillingStateToggle({
  settled,
  openCount,
  onChange,
}: {
  settled: boolean;
  openCount: number;
  onChange: BillingView['changeState'];
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Abrechnungsstand">
      <Button
        variant={settled ? 'ghost' : 'selected'}
        aria-pressed={!settled}
        onClick={() => onChange('open')}
      >
        Offen {openCount}
      </Button>
      <Button
        variant={settled ? 'selected' : 'ghost'}
        aria-pressed={settled}
        onClick={() => onChange('settled')}
      >
        Erledigt
      </Button>
    </div>
  );
}

function MaintenanceBillingContent({
  view,
  onClearSearch,
}: {
  view: BillingView;
  onClearSearch: () => void;
}) {
  const { live, rows, page, settled, searched } = view;
  const [target, setTarget] = useState<BillingTarget | null>(null);
  const router = useRouter();
  const { showBanner } = useBanner();
  if (!live.data) return <BillingReadState live={live} />;
  return (
    <>
      <BillingStateToggle settled={settled} openCount={live.data.openCount} onChange={view.changeState} />
      <StaleRegion stale={live.isStale} onRetry={live.replace} className="space-y-2">
        {rows.items.map(({ item, isOptimistic }) => (
          <BillingRow key={item.job_id} row={item} unconfirmed={isOptimistic} onAction={setTarget} />
        ))}
        {rows.items.length === 0 && (
          <BillingEmpty searched={searched} settled={settled} onClearSearch={onClearSearch} />
        )}
        <ListPagination
          label="Abzurechnende Wartungen"
          page={page}
          total={live.data.total}
          busy={view.busy}
          onPageChange={view.changePage}
        />
      </StaleRegion>
      {target && (
        <MaintenanceBillingDialog
          target={target}
          onClose={() => setTarget(null)}
          onSaving={() => {
            live.invalidate();
            if (target.kind === 'reversal' && target.row.werkflow_invoice_number) {
              rows.update(target.row.job_id, {
                ...target.row,
                decision_id: null,
                decision_kind: null,
                sykasoft_number: null,
                billing_day: null,
                reason: null,
                decided_at: null,
                actor_name: null,
                actor_id: null,
              });
            } else rows.remove(target.row.job_id);
          }}
          // A refused save restores its row and reads the list again, so a stale row cannot linger.
          onFailed={(revertMessage, show) =>
            void (rows.revert(target.row.job_id, revertMessage, show), live.refresh())
          }
          onDenied={() => {
            setTarget(null);
            discardRefusedBillingPage(view, target.row.job_id, showBanner);
          }}
          onSaved={() => {
            rows.settle(target.row.job_id);
            setTarget(null);
            showBanner({ message: 'Die Abrechnungsentscheidung wurde gespeichert.', variant: 'success' });
            router.refresh();
            void live.refresh();
          }}
        />
      )}
    </>
  );
}
