'use client';

import { useState } from 'react';
import { ListPagination } from '@/components/shared/list-pagination';
import { SectionTitle } from '@/components/shared/section-title';
import { LIST_PAGE_SIZE, lastListPage } from '@/lib/ui/list-pagination';
import { ListRow } from '@/components/ui/list-row';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatProfileName, type MemberListEntry } from '@/lib/members/profile-name';
import type { AuditedEntryState, TimeEntryAuditEvent } from '@/lib/time-tracking/types';
import { formatBerlinDateTime } from '@/lib/utils';

import { ENTRY_TYPE_LABELS } from './entry-history-labels';

function describeState(state: AuditedEntryState): string {
  return `${ENTRY_TYPE_LABELS[state.entryType]} · ${formatBerlinDateTime(state.timestamp)}`;
}

function describeAfter(event: TimeEntryAuditEvent): string {
  if (!event.after) return 'Gelöscht';
  const jobNote = event.after.jobId === event.before.jobId ? '' : ' · Auftrag geändert';
  return `${describeState(event.after)}${jobNote}`;
}

type DirectEntryChangesProps = {
  events: readonly TimeEntryAuditEvent[];
  members: readonly MemberListEntry[];
};

/** Renders from the Verlauf's read: its skeleton, failure and stale marking cover this section too. */
export function DirectEntryChanges({ events, members }: DirectEntryChangesProps) {
  const [selectedPage, setPage] = useState(1);
  // Hidden while empty: no entry in the window changed directly.
  if (events.length === 0) return null;
  const page = Math.min(selectedPage, lastListPage(events.length));
  const offset = (page - 1) * LIST_PAGE_SIZE;
  const names = new Map(members.map((member) => [member.user_id, formatProfileName(member)]));
  const changes = events.slice(offset, offset + LIST_PAGE_SIZE).map((event) => ({
    ...event,
    personName: names.get(event.userId) ?? event.personName ?? 'Unbekannt',
    actorName: names.get(event.actorId) ?? event.actorName ?? 'Unbekannt',
  }));

  return (
    <section className="space-y-3" aria-labelledby="direct-entry-changes-heading">
      <div className="space-y-1">
        <SectionTitle id="direct-entry-changes-heading">Direkte Änderungen an erfassten Zeiten</SectionTitle>
        <p className="text-sm text-muted-foreground">
          Admin und Büro können erfasste Zeiten direkt ändern oder löschen. Jede Änderung steht hier mit dem
          Stand davor und danach.
        </p>
      </div>
      <div className="space-y-2">
        <div className="space-y-2 md:hidden">
          {changes.map((event) => (
            <ListRow
              key={event.id}
              className="block space-y-1 wrap-anywhere"
              data-time-entry-audit-event={event.id}
            >
              <p className="text-sm font-medium">{event.personName}</p>
              <p className="text-sm">Vorher: {describeState(event.before)}</p>
              <p className="text-sm">Nachher: {describeAfter(event)}</p>
              <p className="text-sm text-muted-foreground">
                Geändert von {event.actorName} am {formatBerlinDateTime(event.createdAt)}
              </p>
            </ListRow>
          ))}
        </div>
        <div className="hidden md:block">
          <Table scrollLabel="Direkte Änderungen">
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
                  <TableCell className="font-medium wrap-anywhere">{event.personName}</TableCell>
                  <TableCell>{describeState(event.before)}</TableCell>
                  <TableCell>{describeAfter(event)}</TableCell>
                  <TableCell className="wrap-anywhere">{event.actorName}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatBerlinDateTime(event.createdAt)}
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
