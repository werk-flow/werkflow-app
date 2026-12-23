'use client';

import { StatusPill } from '@/components/ui/badge';
import { StaleRegion } from '@/components/shared/stale-region';
import { EmptyState } from '@/components/ui/empty-state';
import { useRef, useState } from 'react';
import { ErrorText } from '@/components/ui/error-text';
import { ListRow } from '@/components/ui/list-row';
import { SectionError } from '@/components/ui/section-error';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { formatBerlinDateTime } from '@/lib/utils';
import { useOrganization } from '@/components/organization/organization-context';
import { useUserProfile } from '@/components/user/user-profile-context';
import { readInBackground } from '@/lib/data/background-read-client';
import { Constants } from '@werkflow/database-types';
import { constrainedValue } from '@/lib/validation/constrained-value';
import { isEntryInClosedPeriod } from '@/lib/time-tracking/closed-period-dates';
import { TIME_ENTRY_STATUS_LABELS, type TimeEntry } from '@/lib/time-tracking/types';
import { correctsTimeOnly, entrySplitIntervals } from '@/lib/time-corrections/entry-source';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useHydrated } from '@/hooks/use-hydrated';
import { useLiveView, type LiveViewResult, type LiveViewState } from '@/hooks/use-live-view';
import { TimeCorrectionDialog } from './time-correction-dialog';
import { useClosedTimePeriods } from './use-closed-time-periods';
import type { MemberListEntry } from '@/lib/members/profile-name';
import { EntryHistoryFilters } from './entry-history-filters';
import { OwnEntryChanges } from './own-entry-changes';
import { getEntryHistoryDisplayName, getEntryTypeLabel } from './entry-history-labels';
import { historyRange, useHistoryFilters } from './entry-history-range';
import {
  EntryHistoryActionCell,
  EntryHistoryRowAction,
  type EntryHistoryRowActionProps,
  type HistoryCorrection,
} from './entry-history-row-action';
import { EntryHistoryActivities } from './entry-history-activities';
import {
  readActivityJobLabels,
  withProfileNames,
  type EntryHistoryData as HistoryRows,
  type EntryHistoryQuery,
  type EntryWithProfile,
  type HistoryLayout,
  type ProfileNames,
} from './entry-history-read';
import { activityDays } from '@/lib/time-tracking/activity-days';
import { intervalAnchor } from '@/lib/time-tracking/activity-intervals';
import { useWithdrawSubmission } from './use-withdraw-submission';

// Settle key for a correction that adds time (no row yet); entry ids are UUIDs.
const NEW_ENTRY_ID = 'new';

type EntryHistoryData = HistoryRows & { intervals: ReturnType<typeof entrySplitIntervals> };

interface EntryHistoryProps {
  organizationId: string;
  members?: MemberListEntry[];
  /** Admin and Büro also see the Admins' own direct changes in the window. */
  showOwnEntryChanges?: boolean;
}

// Entry rows do nothing on click, so neither they nor their skeletons hover.
export const ENTRY_HISTORY_COLUMNS: readonly SkeletonColumn[] = [
  { id: 'employee', header: 'Mitarbeiter', skeleton: <Skeleton className="h-4 w-32" /> },
  { id: 'type', header: 'Typ', skeleton: <Skeleton className="h-4 w-20" /> },
  { id: 'timestamp', header: 'Zeitstempel', skeleton: <Skeleton className="h-4 w-32" /> },
  { id: 'status', header: 'Status', skeleton: <Skeleton className="h-5 w-20 rounded-full" /> },
  { id: 'manual', header: 'Manuell', skeleton: <Skeleton className="h-4 w-8" /> },
  { id: 'reviewedAt', header: 'Bearbeitet am', skeleton: <Skeleton className="h-4 w-32" /> },
  {
    id: 'actions',
    header: 'Aktionen',
    className: 'text-right',
    skeleton: <Skeleton className="ml-auto h-8 w-28" />,
  },
];

function EntryHistoryHeaderRow() {
  return (
    <TableRow>
      {ENTRY_HISTORY_COLUMNS.map((column) => (
        <TableHead key={column.id} className={column.className}>
          {column.header}
        </TableHead>
      ))}
    </TableRow>
  );
}

async function readEntryHistory(
  { layout, organizationId, dateFrom, dateTo, statusFilter, memberFilter, withOwnChanges }: EntryHistoryQuery,
  knownNames: ProfileNames,
  signal: AbortSignal,
): Promise<LiveViewResult<EntryHistoryData>> {
  // The view reads only with a complete date range (its `enabled`).
  if (!dateFrom || !dateTo) return { ok: false };
  try {
    const range = historyRange(dateFrom, dateTo);
    const member = memberFilter !== 'all' ? { userId: memberFilter } : {};
    const status =
      statusFilter === 'all'
        ? undefined
        : constrainedValue(
            Constants.public.Enums.time_entry_status,
            statusFilter,
            'time entry status filter',
          );
    // A status on the read drops pending correction markers, even on approved time.
    const filter = status && status !== 'approved' && layout === 'entries' ? { status } : {};
    const [result, ownChanges] = await Promise.all([
      readInBackground('time-entries', { organizationId, ...range, ...filter, ...member }, signal),
      withOwnChanges
        ? readInBackground('time-entry-audit-events', { organizationId, ...range, ...member }, signal)
        : { success: true as const, events: [] },
    ]);

    if (!result.success || !ownChanges.success) return { ok: false };

    const intervals = entrySplitIntervals(result.entries, range);
    if (layout === 'activities') {
      // The pairing reads the clock once: a start of today runs, an earlier one lacks its end.
      const days = activityDays(result.entries, new Date(), status);
      const jobLabels = await readActivityJobLabels(organizationId, days, signal);
      if (!jobLabels) return { ok: false };
      return {
        ok: true,
        data: { intervals, entries: result.entries, ownChanges: ownChanges.events, days, jobLabels },
      };
    }

    const visible =
      status === 'approved' ? result.entries.filter((entry) => entry.status === 'approved') : result.entries;
    const named = await withProfileNames(visible, knownNames, signal);
    if (!named) return { ok: false };
    // Sort by reviewedAt descending (most recent first), fallback to createdAt
    return {
      ok: true,
      // Names a dropped read learned stay out: the next read asks for them again.
      onCommit: () => {
        for (const [userId, name] of named.learned) knownNames.set(userId, name);
      },
      data: {
        intervals,
        entries: named.entries.sort((a, b) => {
          const dateA = a.reviewedAt ? new Date(a.reviewedAt).getTime() : new Date(a.createdAt).getTime();
          const dateB = b.reviewedAt ? new Date(b.reviewedAt).getTime() : new Date(b.createdAt).getTime();
          return dateB - dateA;
        }),
        ownChanges: ownChanges.events,
        days: [],
        jobLabels: {},
      },
    };
  } catch {
    // A transport failure; the server logs its own failures.
    return { ok: false };
  }
}

/** The activities layout shows its rows as cards at every width, so its skeleton does too. */
function EntryHistorySkeleton({ layout }: { layout: HistoryLayout }) {
  return (
    <>
      <SkeletonList count={5} className={layout === 'entries' ? 'md:hidden' : ''}>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-40" />
        </div>
      </SkeletonList>
      {layout === 'entries' ? (
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <EntryHistoryHeaderRow />
            </TableHeader>
            <TableBody>
              <SkeletonRows columns={ENTRY_HISTORY_COLUMNS} rows={5} />
            </TableBody>
          </Table>
        </div>
      ) : null}
    </>
  );
}

type EntryHistoryRowsProps = Omit<EntryHistoryRowActionProps, 'entry' | 'align' | 'interval'> & {
  entries: EntryWithProfile[];
};

type OfficeRowsProps = EntryHistoryRowsProps & Pick<EntryHistoryData, 'intervals'>;

function officeAction(entry: EntryWithProfile, intervals: OfficeRowsProps['intervals']) {
  return { entry, timeOnly: correctsTimeOnly(entry), interval: intervals.get(entry.id) };
}

// Projected IDs include the position among all employees' entries, which can shift on refresh.
function sameHistoryBoundary(entry: TimeEntry, row: TimeEntry) {
  if (!entry.canonicalSegmentId || entry.correctionApplicationId) return row.id === entry.id;
  return (
    row.canonicalSegmentId === entry.canonicalSegmentId &&
    row.entryType === entry.entryType &&
    row.timestamp === entry.timestamp
  );
}

/* Mobile cards */
function EntryHistoryCards({ entries, intervals, ...actionProps }: OfficeRowsProps) {
  return (
    <div className="space-y-2 md:hidden">
      {entries.map((entry) => (
        <ListRow
          key={entry.id}
          className="block space-y-2"
          data-time-entry={entry.id}
          data-time-entry-status={entry.status}
        >
          <div className="flex items-center justify-between">
            <span className="font-medium">{getEntryTypeLabel(entry)}</span>
            <StatusPill domain="timeEntry" state={entry.status} size="sm">
              {TIME_ENTRY_STATUS_LABELS[entry.status]}
            </StatusPill>
          </div>
          <p className="text-sm font-medium">{getEntryHistoryDisplayName(entry)}</p>
          <p className="text-sm text-muted-foreground">{formatBerlinDateTime(entry.timestamp)}</p>
          {entry.isManual && (
            <span className="inline-block rounded-sm bg-muted px-1.5 py-0.5 text-xs">Manuell</span>
          )}
          <EntryHistoryRowAction {...officeAction(entry, intervals)} {...actionProps} />
        </ListRow>
      ))}
    </div>
  );
}

/* Desktop table */
function EntryHistoryTable({ entries, intervals, ...actionProps }: OfficeRowsProps) {
  return (
    <div className="hidden md:block">
      <Table>
        <TableHeader>
          <EntryHistoryHeaderRow />
        </TableHeader>
        <TableBody>
          {entries.map((entry) => (
            <TableRow key={entry.id} data-time-entry={entry.id} data-time-entry-status={entry.status}>
              <TableCell className="font-medium">{getEntryHistoryDisplayName(entry)}</TableCell>
              <TableCell>{getEntryTypeLabel(entry)}</TableCell>
              <TableCell>{formatBerlinDateTime(entry.timestamp)}</TableCell>
              <TableCell>
                <StatusPill domain="timeEntry" state={entry.status} size="sm">
                  {TIME_ENTRY_STATUS_LABELS[entry.status]}
                </StatusPill>
              </TableCell>
              <TableCell>{entry.isManual ? 'Ja' : 'Nein'}</TableCell>
              <TableCell className="text-muted-foreground">
                {entry.reviewedAt ? formatBerlinDateTime(entry.reviewedAt) : '-'}
              </TableCell>
              <EntryHistoryActionCell {...officeAction(entry, intervals)} {...actionProps} />
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Why „Korrigieren“ is missing on the rows of a closed month. */
function ClosedMonthNote() {
  return (
    <p className="text-sm text-muted-foreground">
      Einträge in abgeschlossenen Monaten lassen sich nicht korrigieren. Ein Admin muss die Periode zuerst
      wieder öffnen.
    </p>
  );
}

/** The found entries: their count, the closed-month note, and the cards or the table. */
function EntryHistoryResults(props: OfficeRowsProps) {
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {props.entries.length} {props.entries.length === 1 ? 'Eintrag' : 'Einträge'} gefunden
      </p>
      {props.entries.some((entry) => isEntryInClosedPeriod(entry, props.closedPeriods)) && (
        <ClosedMonthNote />
      )}
      <EntryHistoryCards {...props} />
      <EntryHistoryTable {...props} />
    </>
  );
}

type EntryHistoryFoundProps = Omit<EntryHistoryRowsProps, 'entries'> & {
  layout: HistoryLayout;
  data: EntryHistoryData;
  /** Back to the default range, every status and every person. */
  onResetFilters: () => void;
};

/** The found time in the viewer's layout, or that the range holds none. */
function EntryHistoryFound({ layout, data, onResetFilters, ...actionProps }: EntryHistoryFoundProps) {
  const { entries, intervals, days, jobLabels } = data;
  if (layout === 'entries' ? entries.length === 0 : days.length === 0) {
    return (
      <EmptyState
        title="Keine Einträge gefunden"
        reason="Im gewählten Zeitraum passt kein Eintrag zu den Filtern."
        onReset={onResetFilters}
      />
    );
  }
  if (layout === 'entries')
    return <EntryHistoryResults entries={entries} intervals={intervals} {...actionProps} />;
  const inClosedMonth = days.some((day) =>
    day.intervals.some((interval) =>
      isEntryInClosedPeriod(intervalAnchor(interval), actionProps.closedPeriods),
    ),
  );
  return (
    <>
      {inClosedMonth && <ClosedMonthNote />}
      <EntryHistoryActivities days={days} intervals={intervals} jobLabels={jobLabels} {...actionProps} />
    </>
  );
}

type EntryHistoryRegionProps = Omit<EntryHistoryRowsProps, 'entries'> & {
  layout: HistoryLayout;
  hasRange: boolean;
  view: LiveViewState<EntryHistoryData>;
  /** The last read failed: the rows stay, marked stale and inert below its retry. */
  isStale: boolean;
  members: MemberListEntry[];
  onResetFilters: () => void;
};

/** Results: a failed refresh keeps the last rows, marked stale and inert below its retry. */
function EntryHistoryRegion({
  layout,
  hasRange,
  view,
  isStale,
  members,
  onResetFilters,
  ...actionProps
}: EntryHistoryRegionProps) {
  const loadError = <SectionError title="Die Einträge konnten nicht geladen werden" onRetry={view.replace} />;

  return !hasRange ? (
    <EmptyState
      title="Zeitraum wählen"
      reason="Ohne Von- und Bis-Datum zeigt die Liste keine Einträge."
      resetLabel="Standardzeitraum zeigen"
      onReset={onResetFilters}
    />
  ) : view.isLoading ? (
    <EntryHistorySkeleton layout={layout} />
  ) : view.data === undefined ? (
    loadError
  ) : (
    <StaleRegion stale={isStale} onRetry={view.replace} className="space-y-4">
      <EntryHistoryFound layout={layout} data={view.data} onResetFilters={onResetFilters} {...actionProps} />
      <OwnEntryChanges events={view.data.ownChanges} members={members} />
    </StaleRegion>
  );
}

/**
 * The viewer, for the actions on their own time. An employee adds forgotten
 * time through the page header's one „Zeit nachtragen“; the office adds time
 * for anyone through a correction here.
 */
function useHistoryViewer(): { currentUserId: string | null; addsTimeHere: boolean; layout: HistoryLayout } {
  const { profile } = useUserProfile();
  const { activeOrg } = useOrganization();
  // Fail closed until the organization loaded: only Admin and Büro add time here.
  return {
    currentUserId: profile?.id ?? null,
    addsTimeHere: activeOrg ? activeOrg.role !== 'employee' : false,
    // The server reads an employee's own time only; the office keeps every entry's detail.
    layout: activeOrg?.role === 'employee' ? 'activities' : 'entries',
  };
}

/** The live read of the history for the chosen filters. */
function useEntryHistoryView(query: EntryHistoryQuery, hasRange: boolean): LiveViewState<EntryHistoryData> {
  const knownNames = useRef<ProfileNames>(new Map());
  const { layout, organizationId, statusFilter, memberFilter, dateFrom, dateTo } = query;
  return useLiveView<EntryHistoryData>({
    // The activities show their jobs' titles, so a renamed job reads again too.
    tables: [
      'time_entries',
      'time_sessions',
      'time_segments',
      'time_correction_requests',
      ...(layout === 'activities' ? (['jobs'] as const) : []),
    ],
    read: ({ signal }) => readEntryHistory(query, knownNames.current, signal),
    enabled: hasRange,
    // A filter change is a new view of the data: discard and read fresh.
    resetKey: [
      layout,
      organizationId,
      statusFilter,
      memberFilter,
      dateFrom?.toISOString() ?? '',
      dateTo?.toISOString() ?? '',
    ].join('|'),
  });
}

export function EntryHistory({
  organizationId,
  members = [],
  showOwnEntryChanges = false,
}: EntryHistoryProps) {
  const hydrated = useHydrated();
  const filters = useHistoryFilters();
  const { dateFrom, dateTo, statusFilter, memberFilter } = filters;
  const hasRange = dateFrom !== undefined && dateTo !== undefined;
  // Undefined closes the dialog, null adds time without an entry.
  const [correction, setCorrection] = useState<HistoryCorrection | null>();
  // The corrected row (or the toolbar for an added time) shows the settle
  // spinner from the dialog's close until the live read carries the change.
  const settling = useBusyIds();
  const closedPeriods = useClosedTimePeriods(organizationId);
  const { currentUserId, addsTimeHere, layout } = useHistoryViewer();
  const view = useEntryHistoryView(
    {
      layout,
      organizationId,
      dateFrom,
      dateTo,
      statusFilter,
      memberFilter,
      withOwnChanges: showOwnEntryChanges,
    },
    hasRange,
  );

  const { withdraw, withdrawError } = useWithdrawSubmission(settling, view.refresh);
  const latestEntry =
    correction && view.data?.entries.find((row) => sameHistoryBoundary(correction.entry, row));

  return (
    <section className="space-y-4" aria-labelledby="entry-history-heading">
      <h2 id="entry-history-heading" className="font-semibold">
        Zeiteinträge
      </h2>
      {/* Filters */}
      <EntryHistoryFilters
        {...filters}
        members={members}
        onRefresh={view.replace}
        hydrated={hydrated}
        onAddTime={addsTimeHere ? () => setCorrection(null) : undefined}
        isSettlingNewEntry={settling.isBusy(NEW_ENTRY_ID)}
      />

      <EntryHistoryRegion
        layout={layout}
        hasRange={hasRange}
        view={view}
        isStale={view.isStale}
        members={members}
        onResetFilters={filters.resetFilters}
        settling={settling}
        hydrated={hydrated}
        setCorrectionEntry={setCorrection}
        closedPeriods={closedPeriods}
        currentUserId={currentUserId}
        withdraw={withdraw}
      />
      <ErrorText>{withdrawError}</ErrorText>
      {correction !== undefined ? (
        <TimeCorrectionDialog
          key={correction?.entry.id ?? 'add'}
          organizationId={organizationId}
          {...correction}
          latestEntry={latestEntry ?? null}
          open
          hideTrigger
          closedPeriods={closedPeriods}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setCorrection(undefined);
          }}
          onSubmitted={() => void settling.run(latestEntry?.id ?? NEW_ENTRY_ID, view.refresh)}
        />
      ) : null}
    </section>
  );
}
