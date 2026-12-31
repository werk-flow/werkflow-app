'use client';

import { useState } from 'react';
import { ListPagination } from '@/components/shared/list-pagination';
import { SectionTitle } from '@/components/shared/section-title';
import { LIST_PAGE_SIZE, lastListPage } from '@/lib/ui/list-pagination';
import { ListRow } from '@/components/ui/list-row';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  TIME_ENTRY_STATUS_LABELS,
  type AuditedEntryState,
  type TimeEntryAuditEvent,
} from '@/lib/time-tracking/types';
import { formatBerlin, formatBerlinDateTime } from '@/lib/utils';

import { HISTORY_NAME } from './entry-history-skeleton';
import { ENTRY_TYPE_LABELS } from './entry-history-labels';

function describeChange(event: TimeEntryAuditEvent) {
  const { before, after } = event;
  const showStatus = after !== null && after.status !== before.status;
  const jobNote = after && after.jobId !== before.jobId ? ' · Auftrag geändert' : '';
  // The repeated autumn hour can hide a one-hour edit behind identical wall times.
  const showZone =
    after &&
    Date.parse(before.timestamp) !== Date.parse(after.timestamp) &&
    formatBerlinDateTime(before.timestamp) === formatBerlinDateTime(after.timestamp);

  function describeState(state: AuditedEntryState): string {
    const status = showStatus ? ` · ${TIME_ENTRY_STATUS_LABELS[state.status]}` : '';
    const time = formatBerlin(state.timestamp, showZone ? 'dateTimeWithZone' : 'dateTime');
    return `${ENTRY_TYPE_LABELS[state.entryType]} · ${time}${status}`;
  }

  return {
    ...event,
    before: describeState(before),
    after: after ? describeState(after) + jobNote : 'Gelöscht',
  };
}

/** Renders from the Verlauf's read: its skeleton, failure and stale marking cover this section too. */
export function DirectEntryChanges({ events }: { events: readonly TimeEntryAuditEvent[] }) {
  const [selectedPage, setPage] = useState(1);
  // Hidden while empty: no entry in the window changed directly.
  if (events.length === 0) return null;
  const page = Math.min(selectedPage, lastListPage(events.length));
  const offset = (page - 1) * LIST_PAGE_SIZE;
  const changes = events.slice(offset, offset + LIST_PAGE_SIZE).map(describeChange);

  return (
    <section className="space-y-3" aria-labelledby="direct-entry-changes-heading">
      <div className="space-y-1">
        <SectionTitle id="direct-entry-changes-heading" className="text-foreground">
          Direkte Änderungen an erfassten Zeiten
        </SectionTitle>
        <p className="text-action text-muted-foreground">
          Admin und Büro können erfasste Zeiten direkt ändern oder löschen. Jede Änderung steht hier mit dem
          Stand davor und danach.
        </p>
      </div>
      <div className="@container/history">
        <div className="divide-y @min-[59.5rem]/history:hidden">
          {changes.map((event) => (
            <ListRow
              key={event.id}
              variant="result"
              className="space-y-1 text-action wrap-anywhere"
              data-time-entry-audit-event={event.id}
            >
              <p className="text-sm font-semibold">{event.personName}</p>
              <p>Vorher: {event.before}</p>
              <p>Nachher: {event.after}</p>
              <p className="text-action text-muted-foreground">
                Geändert von {event.actorName} am {formatBerlinDateTime(event.createdAt)}
              </p>
            </ListRow>
          ))}
        </div>
        <div className="hidden @min-[59.5rem]/history:block">
          <Table list scrollLabel="Direkte Änderungen">
            <TableHeader>
              <TableRow>
                <TableHead>Mitarbeiter</TableHead>
                <TableHead>Vorher</TableHead>
                <TableHead>Nachher</TableHead>
                <TableHead>Geändert von</TableHead>
                <TableHead>Geändert am</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {changes.map((event) => (
                <TableRow key={event.id} data-time-entry-audit-event={event.id}>
                  <TableCell style={HISTORY_NAME} className="font-semibold wrap-anywhere">
                    {event.personName}
                  </TableCell>
                  <TableCell>{event.before}</TableCell>
                  <TableCell>{event.after}</TableCell>
                  <TableCell style={HISTORY_NAME} className="wrap-anywhere">
                    {event.actorName}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    <span className="whitespace-nowrap tabular-nums">
                      {formatBerlinDateTime(event.createdAt)}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
      {events.length > LIST_PAGE_SIZE && (
        <ListPagination label="Direkte Änderungen" page={page} total={events.length} onPageChange={setPage} />
      )}
    </section>
  );
}
