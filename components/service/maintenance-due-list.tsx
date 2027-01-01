'use client';

import type { ReactElement } from 'react';

import { ListResultRow } from '@/components/shared/list-rows';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { InlinePending } from '@/components/ui/inline-pending';
import { Marker } from '@/components/ui/marker';
import { TableRow } from '@/components/ui/table';
import { MAINTENANCE_DUE_STATUS_LABELS, type MaintenanceDueItem } from '@/lib/maintenance/types';
import {
  formatMaintenanceDate,
  MaintenanceCell,
  MaintenanceRows,
  MaintenanceRowsSkeleton,
  MaintenanceSite,
  RecordText,
  TWO_LINES,
  type MaintenanceColumn,
} from './maintenance-rows';

const CREATE_VISIT = (
  <ButtonSkeleton size="sm" variant="outline">
    Auftrag anlegen
  </ButtonSkeleton>
);

/** The columns of the due list, for the loaded rows and their placeholders. */
const DUE_COLUMNS: readonly MaintenanceColumn[] = [
  { id: 'due', header: 'Fälligkeit', className: 'max-w-0', width: '10rem', skeleton: TWO_LINES },
  { id: 'plan', header: 'Plan & Anlage', className: 'max-w-0', skeleton: TWO_LINES },
  { id: 'client', header: 'Kunde & Auftrag', className: 'max-w-0', skeleton: TWO_LINES },
  { id: 'action', header: 'Aktion', className: 'max-w-0', width: '17.5rem', skeleton: CREATE_VISIT },
];

export function MaintenanceDueListSkeleton(): ReactElement {
  return (
    <div aria-hidden="true">
      <MaintenanceRowsSkeleton columns={DUE_COLUMNS} rows={6} action={CREATE_VISIT} />
    </div>
  );
}

export type DueAction = {
  due: MaintenanceDueItem;
  defaultAction: 'create_visit' | 'schedule' | 'complete';
};

type DueRowProps = {
  due: MaintenanceDueItem;
  isBusy: (id: string) => boolean;
  onDueActionClick: (action: DueAction) => void;
};

/** The next step of one due row, held while its last action settles. */
function MaintenanceDueRowActions({ due, isBusy, onDueActionClick }: DueRowProps): ReactElement {
  return (
    <fieldset disabled={isBusy(due.id)} className="flex min-w-0 flex-wrap items-center gap-2">
      {due.status === 'open' ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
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
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onDueActionClick({ due, defaultAction: 'complete' })}
        >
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
      <InlinePending active={isBusy(due.id)} label="Änderungen werden übernommen" />
    </fieldset>
  );
}

const duePill = (due: MaintenanceDueItem): ReactElement => (
  <StatusPill domain="maintenanceDue" state={due.status}>
    {MAINTENANCE_DUE_STATUS_LABELS[due.status]}
  </StatusPill>
);

const OVERDUE = (
  <Marker name="overdue" secondary>
    Überfällig
  </Marker>
);

const equipmentNames = (due: MaintenanceDueItem): string => due.equipment.map((item) => item.name).join(', ');

/** What tells a due row apart for a test, in either rendering. */
const dueRowMarks = (due: MaintenanceDueItem) => ({
  'data-testid': 'maintenance-due-row',
  'data-due-date': due.dueDate,
  'data-overdue': due.overdue ? '' : undefined,
});

function StackedDue(props: DueRowProps): ReactElement {
  const { due } = props;
  return (
    <div {...dueRowMarks(due)}>
      <ListResultRow
        title={formatMaintenanceDate(due.dueDate)}
        status={duePill(due)}
        meta={
          <div className="min-w-0 space-y-0.5 wrap-anywhere">
            {due.overdue && OVERDUE}
            <p>
              <RecordText>{[due.planNumber, equipmentNames(due)].filter(Boolean).join(' · ')}</RecordText>
            </p>
            <p>{due.clientName}</p>
            <MaintenanceSite siteName={due.siteName} jobNumber={due.jobNumber} />
          </div>
        }
      />
      <div className="py-3.5 pt-0">
        <MaintenanceDueRowActions {...props} />
      </div>
    </div>
  );
}

function DueRow(props: DueRowProps): ReactElement {
  const { due } = props;
  return (
    <TableRow {...dueRowMarks(due)} className="text-action">
      <MaintenanceCell>
        <div className="text-sm font-semibold">{formatMaintenanceDate(due.dueDate)}</div>
        <div className="mt-1 flex flex-wrap gap-1">
          {duePill(due)}
          {due.overdue && OVERDUE}
        </div>
      </MaintenanceCell>
      <MaintenanceCell>
        <div>
          <RecordText>{due.planNumber}</RecordText>
        </div>
        <div className="text-xs text-muted-foreground">
          <RecordText>{equipmentNames(due)}</RecordText>
        </div>
      </MaintenanceCell>
      <MaintenanceCell>
        <div>{due.clientName}</div>
        <div className="text-xs text-muted-foreground">
          <MaintenanceSite siteName={due.siteName} jobNumber={due.jobNumber} />
        </div>
      </MaintenanceCell>
      <MaintenanceCell>
        <MaintenanceDueRowActions {...props} />
      </MaintenanceCell>
    </TableRow>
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
    <MaintenanceRows
      columns={DUE_COLUMNS}
      stacked={openDue.map((due) => (
        <StackedDue key={due.id} due={due} isBusy={isBusy} onDueActionClick={onDueActionClick} />
      ))}
    >
      {openDue.map((due) => (
        <DueRow key={due.id} due={due} isBusy={isBusy} onDueActionClick={onDueActionClick} />
      ))}
    </MaintenanceRows>
  );
}
