'use client';

import { Badge } from '@/components/ui/badge';
import { useState } from 'react';
import { SectionError } from '@/components/ui/section-error';
import { useClientRead } from '@/hooks/use-client-read';
import { readInBackground } from '@/lib/data/background-read-client';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { Check, X, Clock, Plus, Pencil, Trash2, Briefcase } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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

function formatWeekdayDate(dateStr: string): string {
  return formatBerlin(dateStr, 'longWeekdayDate');
}

function formatWeekdayDateTime(timestamp: string): string {
  return formatBerlin(timestamp, 'longWeekdayDateTime');
}

/** The clocked span in whole minutes; seconds are dropped, as the clock shows them. */
function clockedMinutes(clockIn: string, clockOut: string): number {
  return Math.floor((new Date(clockOut).getTime() - new Date(clockIn).getTime()) / 60_000);
}

const REQUEST_TYPES = {
  session: { label: 'Neuer Eintrag', icon: Plus },
  edit: { label: 'Änderung', icon: Pencil },
  delete: { label: 'Löschung', icon: Trash2 },
} as const;

/** What the request asks for: a kind and no state, so it is quiet and keeps its own icon. */
function RequestTypeBadge({ type }: { type: keyof typeof REQUEST_TYPES }) {
  const { label, icon: Icon } = REQUEST_TYPES[type];
  return (
    <Badge variant="accent">
      <Icon />
      {label}
    </Badge>
  );
}

// Icon component for request type (left side) - same neutral color for all types
function RequestTypeIcon() {
  return <Clock className="h-4 w-4 text-muted-foreground shrink-0" />;
}

/** The requester, the day, the clocked span and the job of a session request. */
function SessionRequestSummary({ session, displayName }: { session: PendingSession; displayName: string }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2 flex-wrap">
        <RequestTypeIcon />
        <span className="font-medium">{displayName}</span>
        <RequestTypeBadge type="session" />
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{formatWeekdayDate(session.date)}</p>
      {session.clockIn && session.clockOut ? (
        <p className="text-xs text-muted-foreground">
          {formatBerlinTime(session.clockIn.timestamp)} – {formatBerlinTime(session.clockOut.timestamp)}
          <span className="ml-2 text-muted-foreground">
            ({formatDuration(clockedMinutes(session.clockIn.timestamp, session.clockOut.timestamp))})
          </span>
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          {session.clockIn
            ? `Einstempeln: ${formatBerlinTime(session.clockIn.timestamp)}`
            : session.clockOut && `Ausstempeln: ${formatBerlinTime(session.clockOut.timestamp)}`}
        </p>
      )}
      {session.jobTitle && (
        <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
          <Briefcase className="h-3 w-3 shrink-0" />
          <span className="truncate" title={session.jobTitle}>
            {session.jobTitle}
          </span>
        </p>
      )}
    </div>
  );
}

/** Edit, approve and reject a session request. */
function SessionRequestActions({
  loading,
  onEdit,
  onApprove,
  onReject,
}: {
  loading: boolean;
  onEdit: () => void;
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <div className="flex gap-2 shrink-0 ml-4">
      <Button
        variant="outline"
        size="icon"
        label="Bearbeiten"
        pending={loading}
        onClick={onEdit}
        className="text-muted-foreground hover:text-foreground"
      >
        <Pencil className="h-4 w-4" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        label="Genehmigen"
        onClick={onApprove}
        title="Genehmigen - Eintrag bleibt erhalten"
        className="text-success-text hover:bg-success-soft"
      >
        <Check className="h-4 w-4" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        label="Ablehnen"
        onClick={onReject}
        title="Ablehnen - Eintrag wird entfernt"
        className="text-destructive hover:text-destructive hover:bg-destructive-soft"
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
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

// Card for session requests (new entry)
export function SessionRequestCard({
  session,
  editing,
  removed,
  onEditingChange,
  onApprove,
  onReject,
  onRefresh,
  currentUserRole,
  currentUserId,
}: {
  session: PendingSession;
  editing: boolean;
  removed: boolean;
  onEditingChange: (editing: boolean) => void;
  onApprove: () => void;
  onReject: () => void;
  onRefresh: () => void;
  currentUserRole: OrgRole;
  currentUserId: string;
}) {
  const { details, blocks, workSession, close, select, toggle } = useSessionDetails(session, removed);
  const displayName =
    session.firstName || session.lastName
      ? `${session.firstName || ''} ${session.lastName || ''}`.trim()
      : 'Unbekannt';

  return (
    <>
      {!removed && (
        <Card className="py-0" data-testid={`pending-session-${session.id}`} data-user-id={session.userId}>
          <CardContent className="flex items-center justify-between p-4">
            <SessionRequestSummary session={session} displayName={displayName} />

            <SessionRequestActions
              loading={details.loading}
              onEdit={toggle}
              onApprove={onApprove}
              onReject={onReject}
            />
          </CardContent>
          {details.failure && <SectionError failure={details.failure} />}
          {blocks.length > 1 && (
            <CardContent className="grid gap-2 pb-4">
              {blocks.map((block) => {
                const end = block.clockOut?.timestamp ?? block.boundaryAt;
                return (
                  <Button
                    variant="outline"
                    key={block.calendarBlockId}
                    onClick={() => select(block.calendarBlockId)}
                  >
                    {block.clockIn && formatBerlinTime(block.clockIn.timestamp)} –{' '}
                    {end ? formatBerlinTime(end) : 'jetzt'}
                    <span className="truncate">{block.jobTitle ?? 'Ohne Auftrag'}</span>
                  </Button>
                );
              })}
            </CardContent>
          )}
        </Card>
      )}

      {(workSession || editing) && (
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
function ChangeRequestSummary({
  request,
  type,
}: {
  request: ChangeRequestWithDetails;
  type: 'edit' | 'delete';
}) {
  const displayName =
    request.requesterFirstName || request.requesterLastName
      ? `${request.requesterFirstName || ''} ${request.requesterLastName || ''}`.trim()
      : 'Unbekannt';

  const entryTypeLabel = request.entry.entryType === 'clock_in' ? 'Einstempeln' : 'Ausstempeln';

  // Check if this is a paired delete request (has both clock_in and clock_out)
  const isPairedDelete = type === 'delete' && request.pairedEntry !== null;

  // For paired deletes, determine which is clock_in and which is clock_out
  const clockInEntry = request.entry.entryType === 'clock_in' ? request.entry : request.pairedEntry;
  const clockOutEntry = request.entry.entryType === 'clock_out' ? request.entry : request.pairedEntry;

  // Extract date from clock_in timestamp for paired deletes
  const dateStr = isPairedDelete && clockInEntry ? toLocalDateString(new Date(clockInEntry.timestamp)) : '';

  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2 flex-wrap">
        <RequestTypeIcon />
        <span className="font-medium">{displayName}</span>
        <RequestTypeBadge type={type} />
      </div>

      {type === 'edit' ? (
        <>
          <p className="mt-1 text-sm text-muted-foreground">{entryTypeLabel} ändern</p>
          <div className="text-xs text-muted-foreground space-y-0.5 mt-1">
            <p>
              <span className="text-muted-foreground">Aktuell:</span>{' '}
              {formatWeekdayDateTime(request.entry.timestamp)}
            </p>
            {request.proposedTimestamp && (
              <p>
                <span className="text-info-text">Neu:</span>{' '}
                {formatWeekdayDateTime(request.proposedTimestamp)}
              </p>
            )}
          </div>
        </>
      ) : isPairedDelete && clockInEntry && clockOutEntry ? (
        // Paired delete request - show like session requests
        <>
          <p className="mt-1 text-sm text-muted-foreground">{formatWeekdayDate(dateStr)}</p>
          <p className="text-xs text-muted-foreground">
            {formatBerlinTime(clockInEntry.timestamp)} – {formatBerlinTime(clockOutEntry.timestamp)}
            <span className="ml-2 text-muted-foreground">
              ({formatDuration(clockedMinutes(clockInEntry.timestamp, clockOutEntry.timestamp))})
            </span>
          </p>
        </>
      ) : (
        // Single entry delete request
        <>
          <p className="mt-1 text-sm text-muted-foreground">{entryTypeLabel} löschen</p>
          <p className="text-xs text-muted-foreground">{formatWeekdayDateTime(request.entry.timestamp)}</p>
        </>
      )}
    </div>
  );
}

/** Approve and reject an edit or delete request. */
function ChangeRequestActions({
  type,
  onApprove,
  onReject,
}: {
  type: 'edit' | 'delete';
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <div className="flex gap-2 shrink-0 ml-4">
      <Button
        variant="outline"
        size="icon"
        label="Genehmigen"
        onClick={onApprove}
        title={
          type === 'edit'
            ? 'Genehmigen - Änderung wird bestätigt'
            : type === 'delete'
              ? 'Genehmigen - Löschung wird bestätigt'
              : 'Genehmigen'
        }
        className="text-success-text hover:bg-success-soft"
      >
        <Check className="h-4 w-4" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        label="Ablehnen"
        onClick={onReject}
        title={
          type === 'edit'
            ? 'Ablehnen - Änderung wird rückgängig gemacht'
            : type === 'delete'
              ? 'Ablehnen - Eintrag bleibt erhalten'
              : 'Ablehnen'
        }
        className="text-destructive hover:text-destructive hover:bg-destructive-soft"
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}

// Card for change requests (edit/delete)
export function ChangeRequestCard({
  request,
  type,
  onApprove,
  onReject,
}: {
  request: ChangeRequestWithDetails;
  type: 'edit' | 'delete';
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <Card className="py-0">
      <CardContent className="flex items-center justify-between p-4">
        <ChangeRequestSummary request={request} type={type} />

        <ChangeRequestActions type={type} onApprove={onApprove} onReject={onReject} />
      </CardContent>
    </Card>
  );
}
