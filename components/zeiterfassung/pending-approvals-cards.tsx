'use client';

import { DECISIONS, SubmissionRow } from './pending-approvals-layout';
import { useState } from 'react';
import { SectionError } from '@/components/ui/section-error';
import { useClientRead } from '@/hooks/use-client-read';
import { readInBackground } from '@/lib/data/background-read-client';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  submittedEntries,
  type ChangeRequestWithDetails,
  type PendingSession,
} from '@/lib/time-tracking/types';
import type { OrgRole } from '@/lib/roles';
import { formatDuration } from '@/lib/time-tracking/helpers';
import { formatBerlin, formatBerlinTime, toLocalDateString } from '@/lib/utils';

const { Dialog: EntryDetailsDialog } = lazyDialog(() =>
  import('@/components/kalender/entry-details-dialog').then((mod) => mod.EntryDetailsDialog),
);

/** The clocked span in whole minutes; seconds are dropped, as the clock shows them. */
function clockedMinutes(clockIn: string, clockOut: string): number {
  return Math.floor((new Date(clockOut).getTime() - new Date(clockIn).getTime()) / 60_000);
}

function ClockedSpan({ start, end }: { start: string; end: string }) {
  return (
    <span className="whitespace-nowrap">
      {formatBerlinTime(start)} – {formatBerlinTime(end)} ({formatDuration(clockedMinutes(start, end))})
    </span>
  );
}

type DecisionProps = { onApprove: () => void; onReject: () => void };

function DecisionButtons({
  type,
  onApprove,
  onReject,
}: DecisionProps & { type: 'session' | 'edit' | 'delete' }) {
  const titles = {
    session: ['Ablehnen - Eintrag wird entfernt', 'Genehmigen - Eintrag bleibt erhalten'],
    edit: ['Ablehnen - Änderung wird rückgängig gemacht', 'Genehmigen - Änderung wird bestätigt'],
    delete: ['Ablehnen - Eintrag bleibt erhalten', 'Genehmigen - Löschung wird bestätigt'],
  };
  return (
    <>
      <Button variant="outline" size="sm" onClick={onReject} title={titles[type][0]}>
        {DECISIONS.reject}
      </Button>
      <Button variant="outline" size="sm" onClick={onApprove} title={titles[type][1]}>
        {DECISIONS.approve}
      </Button>
    </>
  );
}

function useSessionDetails(session: PendingSession, removed: boolean) {
  const [opened, setOpened] = useState<PendingSession>();
  const [selected, setSelected] = useState<string>();
  const details = useClientRead({
    enabled: Boolean(opened),
    deps: [session.id],
    read: (signal) =>
      readInBackground(
        'pending-session-details',
        submittedEntries(session).map(({ id, updatedAt }) => ({ id, version: updatedAt })),
        signal,
      ),
    failureMessage: 'Die Einträge konnten nicht geladen werden',
  });
  // A fresh queue may reflect changes outside the submitted entries, including approved breaks.
  // Reload in place so the form keeps its draft and the versions it opened with.
  if (!removed && opened && opened !== session) {
    setOpened(session);
    details.reload();
  }
  const blocks = details.data?.blocks ?? [];
  const workSession =
    blocks.length === 1 ? blocks[0] : blocks.find((block) => block.calendarBlockId === selected);
  const close = () => {
    setOpened(undefined);
    setSelected(undefined);
  };

  const toggle = () => (opened ? close() : setOpened(session));
  return { details, blocks, workSession, close, select: setSelected, toggle };
}

function SubmittedBlocks({
  blocks,
  select,
}: Pick<ReturnType<typeof useSessionDetails>, 'blocks' | 'select'>) {
  if (blocks.length <= 1) return null;
  return (
    <div className="grid gap-2">
      {blocks.map((block) => {
        const end = block.clockOut?.timestamp ?? block.boundaryAt;
        return (
          <Button
            variant="outline"
            size="choice"
            key={block.calendarBlockId}
            onClick={() => select(block.calendarBlockId)}
          >
            {block.clockIn && formatBerlinTime(block.clockIn.timestamp)} –{' '}
            {end ? formatBerlinTime(end) : 'jetzt'}
            <span className="min-w-0 wrap-anywhere">{block.jobTitle ?? 'Ohne Auftrag'}</span>
          </Button>
        );
      })}
    </div>
  );
}

function SubmittedTime({ session }: { session: PendingSession }) {
  const displayName =
    session.firstName || session.lastName
      ? `${session.firstName || ''} ${session.lastName || ''}`.trim()
      : 'Unbekannt';

  return (
    <>
      <p>
        <span className="text-sm font-semibold text-foreground">{displayName}</span> · Neuer Eintrag
      </p>
      <p>
        {formatBerlin(session.date, 'weekdayDayMonth')} ·{' '}
        {session.clockIn && session.clockOut ? (
          <ClockedSpan start={session.clockIn.timestamp} end={session.clockOut.timestamp} />
        ) : session.clockIn ? (
          `Einstempeln: ${formatBerlinTime(session.clockIn.timestamp)}`
        ) : (
          session.clockOut && `Ausstempeln: ${formatBerlinTime(session.clockOut.timestamp)}`
        )}
      </p>
      {session.jobTitle && <p>{session.jobTitle}</p>}
    </>
  );
}

export function SessionRequestRow({
  session,
  decisions,
  editing,
  onEditingChange,
  onRefresh,
  currentUserRole,
  currentUserId,
}: {
  session: PendingSession;
  decisions: DecisionProps | undefined;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  onRefresh: () => void;
  currentUserRole: OrgRole;
  currentUserId: string;
}) {
  const { details, blocks, workSession, close, select, toggle } = useSessionDetails(session, !decisions);

  return (
    <>
      {decisions && (
        <SubmissionRow
          session={session}
          actions={
            <>
              <Button
                variant="outline"
                size="icon"
                label="Bearbeiten"
                pending={details.loading}
                onClick={toggle}
              >
                <Pencil />
              </Button>
              <DecisionButtons type="session" {...decisions} />
            </>
          }
          details={
            <>
              {details.failure && <SectionError failure={details.failure} />}
              <SubmittedBlocks blocks={blocks} select={select} />
            </>
          }
        >
          <SubmittedTime session={session} />
        </SubmissionRow>
      )}
      {(editing || workSession) && (
        <EntryDetailsDialog
          open
          reviewOnCard
          jobName={workSession?.jobTitle}
          onEditingChange={onEditingChange}
          onOpenChange={() => {
            onEditingChange(false);
            close();
          }}
          session={workSession}
          currentUserRole={currentUserRole}
          currentUserId={currentUserId}
          onRefresh={onRefresh}
          startInEditMode
        />
      )}
    </>
  );
}

/** The requester and what an edit or delete request changes. */
export function ChangeRequestRow({
  request,
  type,
  ...actions
}: DecisionProps & { request: ChangeRequestWithDetails; type: 'edit' | 'delete' }) {
  const displayName =
    request.requesterFirstName || request.requesterLastName
      ? `${request.requesterFirstName || ''} ${request.requesterLastName || ''}`.trim()
      : 'Unbekannt';

  const entryTypeLabel = request.entry.entryType === 'clock_in' ? 'Einstempeln' : 'Ausstempeln';

  const isPairedDelete = type === 'delete' && request.pairedEntry !== null;

  const clockInEntry = request.entry.entryType === 'clock_in' ? request.entry : request.pairedEntry;
  const clockOutEntry = request.entry.entryType === 'clock_out' ? request.entry : request.pairedEntry;

  const dateStr = isPairedDelete && clockInEntry ? toLocalDateString(new Date(clockInEntry.timestamp)) : '';

  return (
    <SubmissionRow actions={<DecisionButtons type={type} {...actions} />}>
      <p>
        <span className="text-sm font-semibold text-foreground">{displayName}</span> ·{' '}
        {type === 'edit' ? 'Änderung' : 'Löschung'}
      </p>
      {type === 'edit' ? (
        <>
          <p>{entryTypeLabel} ändern</p>
          <p>Aktuell: {formatBerlin(request.entry.timestamp, 'weekdayDateTime')}</p>
          {request.proposedTimestamp && (
            <p>Neu: {formatBerlin(request.proposedTimestamp, 'weekdayDateTime')}</p>
          )}
        </>
      ) : isPairedDelete && clockInEntry && clockOutEntry ? (
        <p>
          {formatBerlin(dateStr, 'weekdayDayMonth')} ·{' '}
          <ClockedSpan start={clockInEntry.timestamp} end={clockOutEntry.timestamp} />
        </p>
      ) : (
        <p>
          {entryTypeLabel} löschen · {formatBerlin(request.entry.timestamp, 'weekdayDateTime')}
        </p>
      )}
    </SubmissionRow>
  );
}
