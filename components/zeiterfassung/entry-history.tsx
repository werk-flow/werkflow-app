'use client';

import { Plus } from 'lucide-react';
import { InlinePending } from '@/components/ui/inline-pending';
import { Button } from '@/components/ui/button';
import { ListPagination } from '@/components/shared/list-pagination';
import { LIST_PAGE_SIZE, lastListPage } from '@/lib/ui/list-pagination';
import { StatusPill } from '@/components/ui/badge';
import { StaleRegion } from '@/components/shared/stale-region';
import { EmptyState } from '@/components/ui/empty-state';
import { useRef, useState } from 'react';
import { ErrorText } from '@/components/ui/error-text';
import { ListRow } from '@/components/ui/list-row';
import { SectionError } from '@/components/ui/section-error';
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/components/ui/table';
import { formatBerlinDateTime } from '@/lib/utils';
import { useOrganization } from '@/components/organization/organization-context';
import { useUserProfile } from '@/components/user/user-profile-context';
import { readInBackground } from '@/lib/data/background-read-client';
import { Constants } from '@werkflow/database-types';
import { constrainedValue } from '@/lib/validation/constrained-value';
import { isEntryInClosedPeriod } from '@/lib/time-tracking/closed-period-dates';
import { TIME_ENTRY_STATUS_LABELS } from '@/lib/time-tracking/types';
import { correctsTimeOnly, entrySplitIntervals } from '@/lib/time-corrections/entry-source';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useHydrated } from '@/hooks/use-hydrated';
import { useLiveView, type LiveViewResult, type LiveViewState } from '@/hooks/use-live-view';
import { TimeCorrectionDialog } from './time-correction-dialog';
import { useClosedTimePeriods } from './use-closed-time-periods';
import type { MemberListEntry } from '@/lib/members/profile-name';
import { EntryHistoryFilters } from './entry-history-filters';
import {
  ADD_TIME,
  HISTORY_TITLE,
  HistoryFrame,
  EntryHistoryHeaderRow,
  EntryHistorySkeleton,
} from './entry-history-skeleton';
import { DirectEntryChanges } from './direct-entry-changes';
import { getEntryHistoryDisplayName, getEntryTypeLabel } from './entry-history-labels';
import { historyRange, useHistoryFilters } from './entry-history-range';
import {
  EntryHistoryActionCell,
  EntryHistoryRowAction,
  historyBoundaryId,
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

type EntryHistoryData = HistoryRows & {
  range: ReturnType<typeof historyRange>;
  intervals: ReturnType<typeof entrySplitIntervals>;
};

interface EntryHistoryProps {
  organizationId: string;
  members?: MemberListEntry[];
  /** Admin and Büro also see direct changes in the window. */
  showDirectEntryChanges?: boolean;
}

async function readEntryHistory(
  {
    layout,
    organizationId,
    dateFrom,
    dateTo,
    statusFilter,
    memberFilter,
    withDirectChanges,
  }: EntryHistoryQuery,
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
        : constrainedValue(Constants.public.Enums.time_entry_status, statusFilter, 'time entry status');
    // A status on the read drops pending correction markers, even on approved time.
    const filter = status && status !== 'approved' && layout === 'entries' ? { status } : {};
    const [result, directChanges] = await Promise.all([
      readInBackground('time-entries', { organizationId, ...range, ...filter, ...member }, signal),
      withDirectChanges
        ? readInBackground('time-entry-audit-events', { organizationId, ...range, ...member }, signal)
        : { success: true as const, events: [] },
    ]);

    if (!result.success || !directChanges.success) return { ok: false };

    const intervals = entrySplitIntervals(result.entries, range);
    if (layout === 'activities') {
      // The pairing reads the clock once: a start of today runs, an earlier one lacks its end.
      const days = activityDays(result.entries, new Date(), status);
      const jobLabels = await readActivityJobLabels(organizationId, days, signal);
      if (!jobLabels) return { ok: false };
      return {
        ok: true,
        data: {
          range,
          intervals,
          entries: result.entries,
          directChanges: directChanges.events,
          days,
          jobLabels,
        },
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
        range,
        intervals,
        entries: named.entries.sort((a, b) => {
          const dateA = a.reviewedAt ? new Date(a.reviewedAt).getTime() : new Date(a.createdAt).getTime();
          const dateB = b.reviewedAt ? new Date(b.reviewedAt).getTime() : new Date(b.createdAt).getTime();
          return dateB - dateA;
        }),
        directChanges: directChanges.events,
        days: [],
        jobLabels: {},
      },
    };
  } catch {
    // A transport failure; the server logs its own failures.
    return { ok: false };
  }
}

type EntryHistoryRowsProps = Omit<EntryHistoryRowActionProps, 'entry' | 'align' | 'interval'> & {
  entries: EntryWithProfile[];
};

type OfficeRowsProps = EntryHistoryRowsProps & Pick<EntryHistoryData, 'intervals'>;

function officeAction(entry: EntryWithProfile, intervals: OfficeRowsProps['intervals']) {
  return { entry, timeOnly: correctsTimeOnly(entry), interval: intervals.get(entry.id) };
}

/* Mobile cards */
function EntryHistoryCards({ entries, intervals, ...actionProps }: OfficeRowsProps) {
  return (
    <div className="divide-y md:hidden">
      {entries.map((entry) => (
        <ListRow
          key={entry.id}
          variant="result"
          className="space-y-1 text-action wrap-anywhere"
          data-time-entry={entry.id}
          data-time-entry-status={entry.status}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold">{getEntryTypeLabel(entry)}</span>
            <StatusPill domain="timeEntry" state={entry.status} size="sm">
              {TIME_ENTRY_STATUS_LABELS[entry.status]}
            </StatusPill>
          </div>
          <p>{getEntryHistoryDisplayName(entry)}</p>
          <p className="text-muted-foreground">
            <span className="tabular-nums whitespace-nowrap">{formatBerlinDateTime(entry.timestamp)}</span>
            {entry.isManual && ' · Manuell'}
          </p>
          {entry.reviewedAt && (
            <p className="text-muted-foreground">
              Bearbeitet am{' '}
              <span className="tabular-nums whitespace-nowrap">{formatBerlinDateTime(entry.reviewedAt)}</span>
            </p>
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
      <Table list>
        <TableHeader>
          <EntryHistoryHeaderRow />
        </TableHeader>
        <TableBody>
          {entries.map((entry) => (
            <TableRow key={entry.id} data-time-entry={entry.id} data-time-entry-status={entry.status}>
              <TableCell className="max-w-50 font-semibold wrap-anywhere">
                {getEntryHistoryDisplayName(entry)}
              </TableCell>
              <TableCell>{getEntryTypeLabel(entry)}</TableCell>
              <TableCell>
                <span className="tabular-nums whitespace-nowrap">
                  {formatBerlinDateTime(entry.timestamp)}
                </span>
              </TableCell>
              <TableCell>
                <StatusPill domain="timeEntry" state={entry.status} size="sm">
                  {TIME_ENTRY_STATUS_LABELS[entry.status]}
                </StatusPill>
              </TableCell>
              <TableCell>{entry.isManual ? 'Ja' : null}</TableCell>
              <TableCell className="text-muted-foreground">
                {entry.reviewedAt ? (
                  <span className="tabular-nums whitespace-nowrap">
                    {formatBerlinDateTime(entry.reviewedAt)}
                  </span>
                ) : (
                  '–'
                )}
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
    <p className="text-action text-muted-foreground">
      Einträge in abgeschlossenen Monaten lassen sich nicht korrigieren. Ein Admin muss die Periode zuerst
      wieder öffnen.
    </p>
  );
}

/** A day can cross a page boundary. Keep its heading with each slice of its activities. */
function activityPage(days: EntryHistoryData['days'], offset: number) {
  let start = 0;
  const page = [];
  for (const day of days) {
    const from = Math.max(0, offset - start);
    const intervals = day.intervals.slice(from, offset + LIST_PAGE_SIZE - start);
    if (intervals.length) page.push({ ...day, intervals });
    start += day.intervals.length;
    if (start >= offset + LIST_PAGE_SIZE) break;
  }
  return page;
}

type EntryHistoryFoundProps = Omit<EntryHistoryRowsProps, 'entries'> & {
  layout: HistoryLayout;
  data: EntryHistoryData;
  /** Back to the default range, every status and every person. */
  onResetFilters: () => void;
};

/** The found time in the viewer's layout, or that the range holds none. */
function EntryHistoryFound({ layout, data, onResetFilters, ...actionProps }: EntryHistoryFoundProps) {
  const [selected, setPage] = useState(1);
  const { entries, intervals, days, jobLabels } = data;
  const office = layout === 'entries';
  const total = office ? entries.length : days.reduce((sum, day) => sum + day.intervals.length, 0);
  const page = Math.min(selected, lastListPage(total));
  if (page !== selected) setPage(page);
  if (!total)
    return (
      <EmptyState
        title="Keine Einträge gefunden"
        reason="Im gewählten Zeitraum passt kein Eintrag zu den Filtern."
        onReset={onResetFilters}
      />
    );
  const offset = (page - 1) * LIST_PAGE_SIZE;
  const inClosedMonth = office
    ? entries.some((entry) => isEntryInClosedPeriod(entry, actionProps.closedPeriods))
    : days.some((day) =>
        day.intervals.some((interval) =>
          isEntryInClosedPeriod(intervalAnchor(interval), actionProps.closedPeriods),
        ),
      );
  const rows = { entries: entries.slice(offset, offset + LIST_PAGE_SIZE), intervals, ...actionProps };
  return (
    <>
      {office && (
        <p className="text-action text-muted-foreground">
          {total} {total === 1 ? 'Eintrag' : 'Einträge'} gefunden
        </p>
      )}
      {inClosedMonth && <ClosedMonthNote />}
      {office ? (
        <>
          <EntryHistoryCards {...rows} />
          <EntryHistoryTable {...rows} />
        </>
      ) : (
        <EntryHistoryActivities
          days={activityPage(days, offset)}
          intervals={intervals}
          jobLabels={jobLabels}
          {...actionProps}
        />
      )}
      {total > LIST_PAGE_SIZE && (
        <ListPagination page={page} total={total} onPageChange={setPage} label={HISTORY_TITLE} />
      )}
    </>
  );
}

type EntryHistoryRegionProps = Omit<EntryHistoryRowsProps, 'entries'> & {
  layout: HistoryLayout;
  hasRange: boolean;
  view: LiveViewState<EntryHistoryData>;
  /** The last read failed: the rows stay, marked stale and inert below its retry. */
  isStale: boolean;
  onResetFilters: () => void;
};

/** Results: a failed refresh keeps the last rows, marked stale and inert below its retry. */
function EntryHistoryRegion({
  layout,
  hasRange,
  view,
  isStale,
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
      <DirectEntryChanges events={view.data.directChanges} />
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
  showDirectEntryChanges = false,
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
      withDirectChanges: showDirectEntryChanges,
    },
    hasRange,
  );

  const { withdraw, withdrawError } = useWithdrawSubmission(settling, view.refresh);
  const correctionId = correction ? historyBoundaryId(correction.entry) : NEW_ENTRY_ID;
  const latestEntry = correction && view.data?.entries.find((row) => historyBoundaryId(row) === correctionId);

  return (
    <HistoryFrame
      action={
        addsTimeHere && (
          <div className="flex items-center gap-2">
            <InlinePending active={settling.isBusy(NEW_ENTRY_ID)} />
            <Button variant="outline" size="sm" disabled={!hydrated} onClick={() => setCorrection(null)}>
              <Plus aria-hidden />
              {ADD_TIME}
            </Button>
          </div>
        )
      }
      filters={<EntryHistoryFilters {...filters} members={members} onRefresh={view.replace} />}
    >
      <ErrorText>{withdrawError}</ErrorText>
      <EntryHistoryRegion
        layout={layout}
        hasRange={hasRange}
        view={view}
        isStale={view.isStale}
        onResetFilters={filters.resetFilters}
        settling={settling}
        hydrated={hydrated}
        setCorrectionEntry={setCorrection}
        closedPeriods={closedPeriods}
        currentUserId={currentUserId}
        withdraw={withdraw}
      />
      {correction !== undefined ? (
        <TimeCorrectionDialog
          key={correctionId}
          organizationId={organizationId}
          {...correction}
          history={view.data ?? undefined}
          latestEntry={latestEntry ?? null}
          open
          hideTrigger
          closedPeriods={closedPeriods}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setCorrection(undefined);
          }}
          onSubmitted={() => void settling.run(correctionId, view.refresh)}
        />
      ) : null}
    </HistoryFrame>
  );
}
