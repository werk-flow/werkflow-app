'use client';

import Link from 'next/link';
import { maintenanceContractHref } from '@/lib/maintenance/contract-page';
import { EmptyState } from '@/components/ui/empty-state';
import type { ReactElement } from 'react';
import { MapPin } from 'lucide-react';

import { Marker } from '@/components/ui/marker';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import type { SkeletonColumn } from '@/components/ui/skeleton-table';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { cn, formatGermanDate } from '@/lib/utils';
import {
  MAINTENANCE_COVERAGE_STATUS_LABELS,
  MAINTENANCE_DUE_STATUS_LABELS,
  MAINTENANCE_RENEWAL_SIGNAL_LABELS,
  type MaintenanceDueItem,
  type MaintenanceWorkspace,
} from '@/lib/maintenance/types';
import type { MaintenanceCoveragePendingDraft } from './maintenance-coverage-dialog';

export function formatMaintenanceDate(value: string | null): string {
  return formatGermanDate(value, { empty: 'Nicht festgelegt' });
}

// One column definition for the due list header and its skeleton (design canon).
const TWO_LINE_CELL = (
  <span className="block space-y-1.5">
    <Skeleton className="h-4 w-40 max-w-full" />
    <Skeleton className="h-3 w-24 max-w-full" />
  </span>
);
const MAINTENANCE_DUE_COLUMNS: readonly SkeletonColumn[] = [
  { id: 'due', header: 'Fälligkeit', className: 'w-32', skeleton: TWO_LINE_CELL },
  { id: 'plan', header: 'Plan & Anlage', skeleton: TWO_LINE_CELL },
  { id: 'client', header: 'Kunde & Auftrag', skeleton: TWO_LINE_CELL },
  { id: 'action', header: 'Aktion', className: 'w-40', skeleton: <Skeleton className="h-8 w-28" /> },
];

// Fixed trailing tracks keep independent row grids aligned. The local 48rem
// breakpoint leaves sidebar tablets in the card layout until content fits.
const DUE_GRID_COLUMNS = '@3xl/maintenance:grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)_10rem]';
const COVERAGE_GRID_COLUMNS = '@3xl/maintenance:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_11rem_10rem]';
/** A due or completed visit row (date, plan, client, actions) inside a `@container/maintenance`. */
export const DUE_ROW_CLASS = cn(
  'grid min-w-0 gap-3 @3xl/maintenance:items-center @3xl/maintenance:gap-4',
  DUE_GRID_COLUMNS,
);
const COVERAGE_ROW_CLASS = cn(
  'grid min-w-0 gap-2 px-4 py-3 @3xl/maintenance:items-center @3xl/maintenance:gap-4',
  COVERAGE_GRID_COLUMNS,
);

function MaintenanceDueHeader(): ReactElement {
  return (
    <div
      data-testid="maintenance-due-header"
      className={cn(
        'hidden gap-4 border-b bg-panel px-4 py-2 text-xs font-medium uppercase tracking-wide @3xl/maintenance:grid',
        DUE_GRID_COLUMNS,
      )}
    >
      {MAINTENANCE_DUE_COLUMNS.map((column) => (
        <span key={column.id} className={column.id === 'action' ? 'text-right' : undefined}>
          {column.header}
        </span>
      ))}
    </div>
  );
}

export function MaintenanceDueListSkeleton(): ReactElement {
  return (
    <div aria-hidden="true" className="@container/maintenance overflow-hidden rounded-lg border">
      <MaintenanceDueHeader />
      <div className="divide-y">
        {Array.from({ length: 6 }, (_, index) => (
          <ListRow key={index} variant="plain" skeleton className={DUE_ROW_CLASS}>
            {MAINTENANCE_DUE_COLUMNS.map((column) => (
              <span key={column.id} className="min-w-0">
                {column.skeleton}
              </span>
            ))}
          </ListRow>
        ))}
      </div>
    </div>
  );
}

export type DueAction = {
  due: MaintenanceDueItem;
  defaultAction: 'create_visit' | 'schedule' | 'complete';
};

/** The next step of one due row, held while its last action settles. */
function MaintenanceDueRowActions({
  due,
  isBusy,
  onDueActionClick,
}: {
  due: MaintenanceDueItem;
  isBusy: (id: string) => boolean;
  onDueActionClick: (action: DueAction) => void;
}): ReactElement {
  return (
    <fieldset
      disabled={isBusy(due.id)}
      className="flex min-w-0 flex-wrap items-center gap-2 @3xl/maintenance:justify-end"
    >
      <InlinePending active={isBusy(due.id)} label="Änderungen werden übernommen" />
      {due.status === 'open' ? (
        <Button
          type="button"
          size="sm"
          onClick={() => onDueActionClick({ due, defaultAction: 'create_visit' })}
        >
          Auftrag anlegen
        </Button>
      ) : !due.planningOccurrenceId ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onDueActionClick({ due, defaultAction: 'schedule' })}
        >
          Termin planen
        </Button>
      ) : (
        <Button type="button" size="sm" onClick={() => onDueActionClick({ due, defaultAction: 'complete' })}>
          Abschließen
        </Button>
      )}
      {due.status === 'visit_created' && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => onDueActionClick({ due, defaultAction: 'complete' })}
        >
          Weitere Aktionen
        </Button>
      )}
    </fieldset>
  );
}

/** „Alle“ or only „Überfällig“; the server filters, counts and pages. */
export function MaintenanceDueFilter({
  overdueOnly,
  overdueCount,
  busy,
  onChange,
}: {
  overdueOnly: boolean;
  /** Overdue due work the search matches. */
  overdueCount: number;
  busy: boolean;
  onChange: (overdueOnly: boolean) => void;
}): ReactElement {
  return (
    <div role="group" aria-label="Fälligkeiten filtern" className="flex flex-wrap items-center gap-1">
      <Button
        type="button"
        size="sm"
        variant={overdueOnly ? 'ghost' : 'selected'}
        aria-pressed={!overdueOnly}
        disabled={busy}
        onClick={() => onChange(false)}
      >
        Alle
      </Button>
      <Button
        type="button"
        size="sm"
        variant={overdueOnly ? 'selected' : 'ghost'}
        aria-pressed={overdueOnly}
        disabled={busy}
        onClick={() => onChange(true)}
      >
        Überfällig
        <span data-testid="maintenance-overdue-count" className="text-xs text-muted-foreground">
          {overdueCount}
        </span>
      </Button>
    </div>
  );
}

/** No due work: the overdue filter or the search found none, or no active plan creates any. */
function DueListEmpty({
  hasAnyDue,
  overdueOnly,
  onResetFilters,
  onOpenPlans,
}: {
  hasAnyDue: boolean;
  overdueOnly: boolean;
  onResetFilters: () => void;
  onOpenPlans: () => void;
}): ReactElement {
  if (hasAnyDue && overdueOnly)
    return (
      <EmptyState
        title="Keine überfällige Fälligkeit gefunden"
        reason="Zu deiner Auswahl liegt keine offene Fälligkeit vor heute."
        resetLabel="Alle Fälligkeiten zeigen"
        onReset={onResetFilters}
      />
    );
  if (hasAnyDue)
    return (
      <EmptyState
        title="Keine Fälligkeiten gefunden"
        reason="Zu deiner Suche gibt es auf dieser Seite keine offene Fälligkeit."
        resetLabel="Suche leeren"
        onReset={onResetFilters}
      />
    );
  return (
    <EmptyState
      title="Keine offenen Wartungsfälligkeiten"
      reason="Ein aktiver Wartungsplan erzeugt die Fälligkeiten der nächsten 18 Monate."
      action={
        <Button variant="outline" onClick={onOpenPlans}>
          Wartungspläne öffnen
        </Button>
      }
    />
  );
}

export function MaintenanceDueList({
  openDue,
  hasAnyDue,
  overdueOnly,
  onResetFilters,
  onOpenPlans,
  isBusy,
  onDueActionClick,
}: {
  openDue: MaintenanceDueItem[];
  /** False while the organization has no open due work at all, whatever the search. */
  hasAnyDue: boolean;
  overdueOnly: boolean;
  /** Clears the search and the overdue filter. */
  onResetFilters: () => void;
  /** Opens the list of plans, the only source of due work. */
  onOpenPlans: () => void;
  isBusy: (id: string) => boolean;
  onDueActionClick: (action: DueAction) => void;
}): ReactElement {
  return openDue.length === 0 ? (
    <DueListEmpty
      hasAnyDue={hasAnyDue}
      overdueOnly={overdueOnly}
      onResetFilters={onResetFilters}
      onOpenPlans={onOpenPlans}
    />
  ) : (
    <div className="@container/maintenance overflow-hidden rounded-lg border">
      <MaintenanceDueHeader />
      <div className="divide-y">
        {openDue.map((due) => (
          <ListRow
            key={due.id}
            variant="plain"
            data-testid="maintenance-due-row"
            data-due-date={due.dueDate}
            data-overdue={due.overdue ? '' : undefined}
            className={DUE_ROW_CLASS}
          >
            <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1 @3xl/maintenance:block">
              <span className="block font-medium">{formatMaintenanceDate(due.dueDate)}</span>
              {due.overdue && <Marker name="overdue">Überfällig</Marker>}
              <span className="block text-xs text-muted-foreground">
                {MAINTENANCE_DUE_STATUS_LABELS[due.status]}
              </span>
            </span>
            <span className="min-w-0">
              <span className="block truncate font-medium">{due.planNumber}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {due.equipment.map((item) => item.name).join(', ')}
              </span>
            </span>
            <span className="min-w-0 text-sm">
              <span className="block truncate">{due.clientName}</span>
              <span className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                <MapPin className="size-3 shrink-0" />
                {due.siteName}
                {due.jobNumber ? ` · Auftrag ${due.jobNumber}` : ''}
              </span>
            </span>
            <MaintenanceDueRowActions due={due} isBusy={isBusy} onDueActionClick={onDueActionClick} />
          </ListRow>
        ))}
      </div>
    </div>
  );
}

export type MaintenanceCoverage = MaintenanceWorkspace['coverages'][number];

const ALL_SITES = 'Alle Einsatzorte';

/** How many running plans a contract holds, in words. */
function runningPlansLabel(count: number): string {
  if (count === 0) return 'Kein laufender Plan';
  return count === 1 ? '1 laufender Plan' : `${count} laufende Pläne`;
}

function MaintenancePendingCoverageRow({ draft }: { draft: MaintenanceCoveragePendingDraft }): ReactElement {
  return (
    <div
      {...unconfirmedMarker(true)}
      role="status"
      aria-label="Wird gespeichert"
      data-pending-row=""
      className={cn(COVERAGE_ROW_CLASS, 'opacity-70')}
    >
      <span className="flex min-w-0 items-center gap-2 break-words">
        <InlinePending active />
        <span className="min-w-0">
          <span className="block font-medium">Wartungsvertrag wird gespeichert</span>
          <span className="text-xs text-muted-foreground">{draft.reference ?? 'Keine Referenz'}</span>
        </span>
      </span>
      <span className="min-w-0 break-words text-sm">
        <span className="block">{draft.clientName}</span>
        <span className="text-xs text-muted-foreground">{draft.siteName ?? ALL_SITES}</span>
      </span>
    </div>
  );
}

function MaintenanceCoverageRow({
  coverage,
  onFollowUpClick,
  onDocumentsClick,
}: {
  coverage: MaintenanceCoverage;
  onFollowUpClick: (coverage: MaintenanceCoverage) => void;
  onDocumentsClick: (coverage: MaintenanceCoverage) => void;
}): ReactElement {
  return (
    <div data-testid="maintenance-coverage-row" className={COVERAGE_ROW_CLASS}>
      <span className="min-w-0 break-words">
        <span className="block font-medium">
          <Link
            href={maintenanceContractHref(coverage.coverageNumber)}
            className="text-primary-text hover:underline"
          >
            {coverage.coverageNumber}
          </Link>
        </span>
        <span className="text-xs text-muted-foreground">
          {coverage.reference ?? 'Keine Referenz'} · {MAINTENANCE_COVERAGE_STATUS_LABELS[coverage.status]}
        </span>
      </span>
      <span className="min-w-0 break-words text-sm">
        <span className="block">{coverage.clientName}</span>
        <span className="block text-xs text-muted-foreground">{coverage.siteName ?? ALL_SITES}</span>
        <span className="text-xs text-muted-foreground">{runningPlansLabel(coverage.runningPlanCount)}</span>
      </span>
      <span className="min-w-0 break-words text-sm">
        <span className="block">{MAINTENANCE_RENEWAL_SIGNAL_LABELS[coverage.renewalSignal]}</span>
        <span className="text-xs text-muted-foreground">{formatMaintenanceDate(coverage.reviewDueDate)}</span>
      </span>
      <span className="flex min-w-0 flex-wrap gap-2 @3xl/maintenance:justify-end">
        <Button type="button" size="sm" variant="outline" onClick={() => onFollowUpClick(coverage)}>
          Wiedervorlage
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => onDocumentsClick(coverage)}>
          Dokumente
        </Button>
      </span>
    </div>
  );
}

export function MaintenanceCoverageList({
  coverages,
  hasAnyCoverage,
  onResetSearch,
  pendingCoverages,
  onFollowUpClick,
  onDocumentsClick,
  onCreate,
}: {
  coverages: MaintenanceCoverage[];
  /** False while the organization has no contract at all, whatever the search. */
  hasAnyCoverage: boolean;
  onResetSearch: () => void;
  pendingCoverages: MaintenanceCoveragePendingDraft[];
  onFollowUpClick: (coverage: MaintenanceCoverage) => void;
  onDocumentsClick: (coverage: MaintenanceCoverage) => void;
  onCreate: () => void;
}): ReactElement {
  if (coverages.length === 0 && pendingCoverages.length === 0 && hasAnyCoverage) {
    return (
      <EmptyState
        title="Keine Wartungsverträge gefunden"
        reason="Zu deiner Suche gibt es auf dieser Seite keinen Wartungsvertrag."
        resetLabel="Suche leeren"
        onReset={onResetSearch}
      />
    );
  }
  return coverages.length === 0 && pendingCoverages.length === 0 ? (
    <EmptyState
      title="Noch keine Wartungsverträge"
      reason="Ein Vertrag hält fest, welche Anlagen eines Kunden du regelmäßig wartest: eine Anlage, ein Haus oder alle Häuser."
      action={
        <Button variant="outline" onClick={onCreate}>
          Ersten Wartungsvertrag erfassen
        </Button>
      }
    />
  ) : (
    <div className="@container/maintenance overflow-hidden rounded-lg border">
      <div
        data-testid="maintenance-coverage-header"
        className={cn(
          'hidden gap-4 border-b bg-panel px-4 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground @3xl/maintenance:grid',
          COVERAGE_GRID_COLUMNS,
        )}
      >
        <span>Wartungsvertrag</span>
        <span>Kunde & Einsatzort</span>
        <span>Wiedervorlage</span>
        <span className="text-right">Aktion</span>
      </div>
      <div className="divide-y">
        {pendingCoverages.map((draft) => (
          <MaintenancePendingCoverageRow key={draft.id} draft={draft} />
        ))}
        {coverages.map((coverage) => (
          <MaintenanceCoverageRow
            key={coverage.id}
            coverage={coverage}
            onFollowUpClick={onFollowUpClick}
            onDocumentsClick={onDocumentsClick}
          />
        ))}
      </div>
    </div>
  );
}
