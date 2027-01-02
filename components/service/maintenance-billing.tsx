'use client';

import { Fragment, useState, type ReactNode } from 'react';
import { useOrganization } from '@/components/organization/organization-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { useRouter } from 'next/navigation';
import { InlinePending } from '@/components/ui/inline-pending';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { SectionError } from '@/components/ui/section-error';
import { TabCount } from '@/components/ui/page-tab-label';
import { Skeleton } from '@/components/ui/skeleton';
import { TableRow } from '@/components/ui/table';
import { useBanner } from '@/components/ui/banner';
import { StaleRegion } from '@/components/shared/stale-region';
import { PageActionUnavailable } from '@/components/shared/page-action';
import { RegionContent, type RegionState } from '@/components/shared/section';
import { ListResultRow } from '@/components/shared/list-rows';
import { MAINTENANCE_SCOPE_OUTCOME_LABELS } from '@/lib/maintenance/types';
import type { MaintenanceBillingRow } from '@/lib/maintenance/billing-types';
import { formatGermanDate, formatBerlinDateTime } from '@/lib/utils';
import { MaintenanceBillingDialog, type BillingTarget } from './maintenance-billing-dialog';
import {
  MaintenanceCell,
  MaintenanceRows,
  MaintenanceRowsSkeleton,
  PAGER_LINE,
  RecordText,
  TWO_LINES,
  type MaintenanceColumn,
} from './maintenance-rows';
import type { useMaintenanceBilling } from './use-maintenance-billing';

export type BillingView = ReturnType<typeof useMaintenanceBilling>;

/** A role change removes the office reader and its retained page, including open dialogs. */
export function MaintenanceOfficeBoundary({ children }: { children: ReactNode }) {
  const { activeOrg, refreshMemberships } = useOrganization();
  if (!activeOrg || !canDoOfficeWork(activeOrg.role))
    return (
      <>
        <PageActionUnavailable />
        <SectionError title="Du hast keinen Zugriff auf die Wartung" onRetry={refreshMemberships} />
      </>
    );
  return <Fragment key={activeOrg.orgId}>{children}</Fragment>;
}

/**
 * The outcome's pill above the report's state, which takes two lines in its narrow column, with the deeper
 * bottom padding of the loaded cells.
 */
const OUTCOME_AND_REPORT = (
  <>
    <Skeleton className="h-5.5 w-20" />
    <Skeleton className="mt-1 h-3 w-24 max-w-full" />
    <Skeleton className="mt-1 mb-1.5 h-3 w-24 max-w-full" />
  </>
);

const BILLING_COLUMNS: readonly MaintenanceColumn[] = [
  { id: 'visit', header: 'Besuch', className: 'max-w-0', width: '26%', skeleton: TWO_LINES },
  { id: 'equipment', header: 'Anlage & Plan', className: 'max-w-0', skeleton: TWO_LINES },
  { id: 'outcome', header: 'Ergebnis', className: 'max-w-0', width: '10rem', skeleton: OUTCOME_AND_REPORT },
  {
    id: 'billing',
    header: 'Abrechnung',
    className: 'max-w-0',
    width: '37%',
    skeleton: <Skeleton className="h-8 w-40" />,
  },
];

type BillingRowProps = {
  row: MaintenanceBillingRow;
  onAction: (target: BillingTarget) => void;
  unconfirmed: boolean;
};

/** The facts of one line; a job without a customer, say, leaves its part out. */
const factsLine = (...facts: Array<string | null>) => facts.filter(Boolean).join(' · ');
const visitTitle = (row: MaintenanceBillingRow) => factsLine(row.job_number, formatGermanDate(row.visit_day));
const visitCustomer = (row: MaintenanceBillingRow) => factsLine(row.client_name, row.site_name);
const reportState = (row: MaintenanceBillingRow) =>
  `Servicebericht ${row.has_report ? 'abgelegt' : 'noch nicht abgelegt'}`;

function VisitOutcomes({ outcomes }: Pick<MaintenanceBillingRow, 'outcomes'>) {
  return outcomes.map((outcome) => (
    <StatusPill key={outcome} domain="maintenanceOutcome" state={outcome}>
      {MAINTENANCE_SCOPE_OUTCOME_LABELS[outcome]}
    </StatusPill>
  ));
}

/** What settled the visit, who decided it and when. */
function SettlementFacts({ row }: Pick<BillingRowProps, 'row'>) {
  return (
    <div className="min-w-0 space-y-0.5 text-action wrap-anywhere">
      {row.werkflow_invoice_number && (
        <p>
          <RecordText>{`Rechnung ${row.werkflow_invoice_number}`}</RecordText>
        </p>
      )}
      {row.decision_id && (
        <p>
          <RecordText>
            {row.decision_kind === 'in_sykasoft_abgerechnet'
              ? factsLine(
                  'In Sykasoft abgerechnet',
                  row.sykasoft_number,
                  formatGermanDate(row.billing_day, { empty: 'Nicht erfasst' }),
                )
              : factsLine('Nicht abzurechnen', row.reason)}
          </RecordText>
        </p>
      )}
      {row.decided_at && (
        <p className="text-xs text-muted-foreground">
          {row.actor_name || 'Unbekannte Person'} · {formatBerlinDateTime(row.decided_at)}
        </p>
      )}
    </div>
  );
}

/**
 * The visit's settlement, or the two ways to decide it. A refused save renders the row anew, so each
 * button carries a key by which the closing dialog finds it again; `layout` tells its two renderings apart.
 */
function BillingDecision({
  row,
  onAction,
  layout,
}: Omit<BillingRowProps, 'unconfirmed'> & { layout: 'stacked' | 'table' }) {
  const action = (kind: BillingTarget['kind'], label: string) => (
    <Button
      type="button"
      size="sm"
      variant="outline"
      data-focus-key={`maintenance-billing:${layout}:${kind}:${row.job_id}`}
      onClick={() => onAction({ row, kind })}
    >
      {label}
    </Button>
  );
  if (!row.settled)
    return (
      <div className="flex flex-wrap gap-2">
        {action('in_sykasoft_abgerechnet', 'In Sykasoft abgerechnet')}
        {action('nicht_abzurechnen', 'Nicht abrechnen')}
      </div>
    );
  return (
    <div
      className={
        layout === 'table' ? 'flex items-baseline justify-between gap-3' : 'flex flex-col items-start gap-2'
      }
    >
      <SettlementFacts row={row} />
      {row.decision_id && action('reversal', 'Zurücknehmen')}
    </div>
  );
}

function StackedBillingRow({ row, onAction, unconfirmed }: BillingRowProps) {
  return (
    <div data-row-id={row.job_id}>
      <ListResultRow
        pending={unconfirmed}
        title={visitTitle(row)}
        status={
          <div className="flex flex-col items-end gap-1">
            <VisitOutcomes outcomes={row.outcomes} />
          </div>
        }
        meta={
          <div className="min-w-0 space-y-0.5 wrap-anywhere">
            <p>{visitCustomer(row)}</p>
            <p>
              <RecordText>{factsLine(row.equipment || 'Anlage nicht erfasst', row.plans)}</RecordText>
            </p>
            <p>{reportState(row)}</p>
          </div>
        }
      />
      <div className="py-3.5 pt-0">
        <BillingDecision row={row} onAction={onAction} layout="stacked" />
      </div>
    </div>
  );
}

function BillingRow({ row, onAction, unconfirmed }: BillingRowProps) {
  return (
    <TableRow rowId={row.job_id} unconfirmed={unconfirmed} className="text-action">
      <MaintenanceCell>
        <div className="flex items-center gap-2 text-sm font-semibold">
          <span className="min-w-0">
            <RecordText>{visitTitle(row)}</RecordText>
          </span>
          <InlinePending active={unconfirmed} />
        </div>
        <div className="text-xs text-muted-foreground">{visitCustomer(row)}</div>
      </MaintenanceCell>
      <MaintenanceCell>
        <div>
          <RecordText>{row.equipment || 'Anlage nicht erfasst'}</RecordText>
        </div>
        <div className="text-xs text-muted-foreground">
          <RecordText>{row.plans}</RecordText>
        </div>
      </MaintenanceCell>
      <MaintenanceCell>
        {/* A pill's baseline is its icon's lower edge, 2 px below the one of its word. */}
        <div className="relative top-0.5 flex flex-wrap gap-1">
          <VisitOutcomes outcomes={row.outcomes} />
        </div>
        <div className="mt-1 text-xs text-muted-foreground">{reportState(row)}</div>
      </MaintenanceCell>
      <MaintenanceCell>
        <BillingDecision row={row} onAction={onAction} layout="table" />
      </MaintenanceCell>
    </TableRow>
  );
}

function BillingRowsSkeleton() {
  return (
    <>
      <MaintenanceRowsSkeleton
        columns={BILLING_COLUMNS}
        rows={3}
        action={
          <ButtonSkeleton size="sm" variant="outline">
            In Sykasoft abgerechnet
          </ButtonSkeleton>
        }
      />
      {PAGER_LINE}
    </>
  );
}

/** The visits of the chosen state. The page keeps the switch between the states, and the pager. */
export function MaintenanceBilling({
  view,
  pastEnd,
  onClearSearch,
}: {
  view: BillingView;
  /** The way back from a page after the last one. */
  pastEnd: RegionState | null;
  onClearSearch: () => void;
}) {
  const { live } = view;
  if (live.data === null)
    return <SectionError title="Du hast keinen Zugriff auf die Abrechnung." onRetry={live.replace} />;
  if (live.data)
    return <MaintenanceBillingContent view={view} pastEnd={pastEnd} onClearSearch={onClearSearch} />;
  return live.isLoading ? (
    <BillingRowsSkeleton />
  ) : (
    <SectionError title="Die Abrechnung konnte nicht geladen werden." onRetry={live.replace} />
  );
}

function discardRefusedBillingPage(
  view: BillingView,
  jobId: string,
  showBanner: ReturnType<typeof useBanner>['showBanner'],
) {
  view.rows.revert(jobId, 'Die Entscheidung wurde abgelehnt. Lade die Abrechnung neu.', (message) =>
    showBanner({ message, variant: 'error' }),
  );
  view.discard();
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

export function BillingStateToggle({
  settled,
  openCount,
  onChange,
}: {
  settled: boolean;
  /** Unknown until the first read answers. */
  openCount: number | undefined;
  onChange: (settled: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Abrechnungsstand">
      <Button
        type="button"
        size="sm"
        variant={settled ? 'ghost' : 'selected'}
        aria-pressed={!settled}
        onClick={() => onChange(false)}
      >
        Offen <TabCount>{openCount}</TabCount>
      </Button>
      <Button
        type="button"
        size="sm"
        variant={settled ? 'selected' : 'ghost'}
        aria-pressed={settled}
        onClick={() => onChange(true)}
      >
        Erledigt
      </Button>
    </div>
  );
}

/** An invoiced visit whose decision is taken back: it stays settled by its invoice. */
const withoutDecision = (row: MaintenanceBillingRow): MaintenanceBillingRow => ({
  ...row,
  decision_id: null,
  decision_kind: null,
  sykasoft_number: null,
  billing_day: null,
  reason: null,
  decided_at: null,
  actor_name: null,
  actor_id: null,
});

function MaintenanceBillingContent({
  view,
  pastEnd,
  onClearSearch,
}: Parameters<typeof MaintenanceBilling>[0]) {
  const { live, rows, settled, searched } = view;
  const [target, setTarget] = useState<BillingTarget | null>(null);
  const router = useRouter();
  const { showBanner } = useBanner();
  return (
    <>
      <StaleRegion stale={live.isStale} onRetry={live.replace}>
        {rows.items.length > 0 ? (
          <MaintenanceRows
            columns={BILLING_COLUMNS}
            stacked={rows.items.map(({ item, isOptimistic }) => (
              <StackedBillingRow
                key={item.job_id}
                row={item}
                unconfirmed={isOptimistic}
                onAction={setTarget}
              />
            ))}
          >
            {rows.items.map(({ item, isOptimistic }) => (
              <BillingRow key={item.job_id} row={item} unconfirmed={isOptimistic} onAction={setTarget} />
            ))}
          </MaintenanceRows>
        ) : pastEnd ? (
          <RegionContent state={pastEnd} />
        ) : (
          <BillingEmpty searched={searched} settled={settled} onClearSearch={onClearSearch} />
        )}
      </StaleRegion>
      {target && (
        <MaintenanceBillingDialog
          target={target}
          onClose={() => setTarget(null)}
          onSaving={() => {
            live.invalidate();
            if (target.kind === 'reversal' && target.row.werkflow_invoice_number) {
              rows.update(target.row.job_id, withoutDecision(target.row));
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
