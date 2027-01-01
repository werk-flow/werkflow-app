'use client';

import { useState, type ComponentProps, type ReactNode } from 'react';

import { useClockState } from '@/components/clock-state-context';
import ClockUnsentReplacement from '@/components/clock-unsent-replacement';
import {
  SetAsideRecords,
  UnreadableStopActions,
  useCopyForSupport,
} from '@/components/clock-unsent-set-aside';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import {
  UnsentEventList,
  UnsentStatusBadge,
  unsentChainReason,
  unsentChainStatus,
} from '@/components/clock-unsent-list';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import type { FiledManualTime } from '@/components/use-manual-entry-form-submit';
import { usePendingTask } from '@/hooks/use-server-action';
import { clockHolder } from '@/lib/field-sync/device/clock-device';
import {
  deleteUnsentTimeEvents,
  resendRefusedTimeEvent,
  sendUnsentNow,
} from '@/lib/field-sync/device/clock-outbox';
import {
  chainIsOnlyNotes,
  chainSessionRuns,
  correctionOffered,
  correctionScope,
  deletionScope,
  type ClockDeviceView,
  type RemovalReason,
} from '@/lib/field-sync/device/time-outbox';
import { sessionReplacement } from '@/lib/field-sync/device/time-outbox-replacement';
import { logError } from '@/lib/logging';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { formatBerlinTime, parseIsoLocalDate } from '@/lib/utils';

// The one lazy entry of the clock's outbox: the call that attaches a page to it, and the view below.
export { attachClockOutbox } from '@/lib/field-sync/device/clock-outbox';

// The clock's view of the events this phone holds unsent (decision record
// 0010, the 2026-11-11 amendment "the time outbox"). The clock dock and its
// sheet load this file only while such events exist.

/**
 * The existing correction request, loaded when the person asks for it: its form is far larger than
 * this view. A load that fails without signal closes it with an error banner; the next tap retries.
 */
const CorrectionDialog = lazyDialog(() =>
  import('@/components/manual-entry-dialog').then(({ ManualEntryDialog }) => {
    function ClockCorrectionDialog({
      open,
      onOpenChange,
      ...props
    }: Omit<ComponentProps<typeof ManualEntryDialog>, 'controlledOpen' | 'onOpenChange'> & {
      open: boolean;
      onOpenChange: (open: boolean) => void;
    }) {
      return <ManualEntryDialog {...props} controlledOpen={open} onOpenChange={onOpenChange} />;
    }
    return ClockCorrectionDialog;
  }),
);

const TAP_STILL_SENDING =
  'Eine Stempelzeit wird gerade noch gesendet. Warte einen Moment und versuche es dann erneut.';
const STORAGE_FAILED = 'Der Speicher deines Geräts hat nicht geantwortet. Bitte versuche es erneut.';

/** Runs one outbox action at a time and shows its failure under the buttons. */
function useOutboxAction() {
  const { run, isPending } = usePendingTask();
  const [running, setRunning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Answers whether the action succeeded; a failure stays shown at its action. */
  /** `task` may answer a sentence for the person: then the action did not go through, and it shows. */
  async function perform(id: string, task: () => Promise<string | void>): Promise<boolean> {
    setError(null);
    setRunning(id);
    let succeeded = false;
    await run(async () => {
      try {
        const notice = await task();
        if (notice) setError(notice);
        else succeeded = true;
      } catch (failure) {
        logError('clock outbox: action failed', failure);
        setError(STORAGE_FAILED);
      } finally {
        setRunning(null);
      }
    });
    return succeeded;
  }
  return { perform, running, isPending, error };
}

/**
 * The addition the first day's kept events prefill: their day, its first start and its last end, and
 * the events themselves, from which the form's timeline starts when a start and an end can't hold them. A
 * chain of a session the server holds or held is replaced instead (clock-unsent-replacement.tsx).
 * With a captured end the form asks for start and end: a filed start alone would let that end leave the phone.
 * Notes prefill no time, only the day `noteDay` was captured on.
 */
function correctionPrefill(day: ClockDeviceView['events'], noteDay: string | undefined) {
  const first = day[0];
  const end = day.findLast((event) => event.action === 'end');
  if (!first) return noteDay ? { preselectedDate: parseIsoLocalDate(formatBerlinLocalDate(noteDay)) } : {};
  const date = formatBerlinLocalDate(first.capturedAt);
  return {
    preselectedDate: parseIsoLocalDate(date),
    keptEvents: day,
    ...(first.action === 'start' ? { preselectedClockInTime: formatBerlinTime(first.capturedAt) } : {}),
    ...(end ? { preselectedClockOutTime: formatBerlinTime(end.capturedAt), lockEntryMode: true } : {}),
  };
}

/**
 * Whether the filed request records the kept session: the person's own time, on its day, that still holds
 * the start the form opened with. The person may correct that start, so its time is not compared. An end
 * filed alone, or other hours after the start was removed, cover nothing the phone holds.
 */
function coversSession(
  filed: FiledManualTime,
  userId: string | undefined,
  session: ClockDeviceView['events'],
): boolean {
  const first = session[0];
  if (!first || !filed.holdsKeptStart) return false;
  return filed.userId === userId && filed.day === formatBerlinLocalDate(first.capturedAt);
}

/** The order that keeps the captured times and counts them once, where the phone cannot replace the session's end itself. */
function OpenSessionSteps({ timesWhere, onlyNotes }: { timesWhere: string; onlyNotes: boolean }) {
  return (
    <div className="space-y-1 text-sm text-muted-foreground" data-clock-open-session>
      <p>Diese Zeiten gehören zu einer Zeiterfassung, die noch läuft. So gehst du vor:</p>
      <ol className="list-decimal space-y-0.5 pl-5">
        <li>Notiere dir die Zeiten {timesWhere}.</li>
        <li>Lösche sie hier.</li>
        <li>Beende die laufende Zeiterfassung über die Uhr.</li>
        <li>Beantrage dann eine Zeitkorrektur mit {onlyNotes ? 'den richtigen' : 'diesen'} Zeiten.</li>
      </ol>
    </div>
  );
}

/** The order that settles notes of a wrong clock: only the person knows the right times. */
function NoteSteps() {
  return (
    <div className="space-y-1 text-sm text-muted-foreground" data-clock-note-steps>
      <p>So gehst du vor:</p>
      <ol className="list-decimal space-y-0.5 pl-5">
        <li>Vergleiche die Zeiten unten mit deiner Zeiterfassung.</li>
        <li>
          Beantrage für jede Erfassung, die fehlt oder falsch ist, eine Zeitkorrektur mit den richtigen
          Zeiten.
        </li>
        <li>Lösche danach die Zeiten hier.</li>
      </ol>
    </div>
  );
}

function DeleteUnsentDialog({
  asked,
  sessionRuns,
  onOpenChange,
  onConfirm,
  pending,
  error,
}: {
  /** The events the question asks about, or null while none is open. */
  asked: ClockDeviceView | null;
  sessionRuns: boolean;
  onOpenChange: (open: boolean) => void;
  /** Answers whether the events were deleted: only then does the question close. */
  onConfirm: () => Promise<boolean>;
  pending: boolean;
  error: string | null;
}) {
  const count = asked?.events.length ?? 0;
  // The times of a session that still runs, and of notes, are the person's only record: they show here too.
  const shown = asked && (sessionRuns || chainIsOnlyNotes(asked)) ? asked : null;
  return (
    <AlertDialog open={asked !== null} onOpenChange={onOpenChange} pending={pending}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Nicht übertragene Zeiten löschen?</AlertDialogTitle>
          <AlertDialogDescription>
            {count === 1
              ? 'Die Stempelzeit wird von diesem Gerät gelöscht und nicht erfasst.'
              : `Die ${count} Stempelzeiten werden von diesem Gerät gelöscht und nicht erfasst.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {shown && (
          <div className="space-y-3">
            <UnsentEventList view={shown} />
            {sessionRuns && <OpenSessionSteps timesWhere="oben" onlyNotes={chainIsOnlyNotes(shown)} />}
          </div>
        )}
        <AlertDialogFooter error={error}>
          <AlertDialogCancel>Abbrechen</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            pending={pending}
            onClick={(event) => {
              // The dialog stays until the device answered, and stays open with the failure.
              event.preventDefault();
              void onConfirm().then((deleted) => deleted && onOpenChange(false));
            }}
          >
            Endgültig löschen
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** The person's choices for the chain: send it now while it waits, or settle it once it stopped. */
function UnsentActions({
  status,
  running,
  busy,
  onSend,
  onResend,
  canCorrect,
  onCorrect,
  unreadableActions,
  onDelete,
}: {
  status: ReturnType<typeof unsentChainStatus>;
  /** False for an unreadable stop, and for a chain of a session the server holds or held: its own flow corrects it. */
  canCorrect: boolean;
  running: string | null;
  busy: boolean;
  onSend: () => void;
  onResend: () => void;
  onCorrect: () => void;
  /** The choices of an unreadable stop besides „Löschen“ (clock-unsent-set-aside.tsx). */
  unreadableActions: ReactNode;
  onDelete: () => void;
}) {
  if (status === 'pending')
    return (
      <Button
        type="button"
        variant="outline"
        size="touch"
        pending={running === 'send'}
        disabled={busy}
        onClick={onSend}
      >
        Jetzt senden
      </Button>
    );
  return (
    <div className="flex flex-wrap gap-2">
      {status === 'failed' && (
        <Button
          type="button"
          variant="outline"
          size="touch"
          pending={running === 'resend'}
          disabled={busy}
          onClick={onResend}
        >
          Erneut senden
        </Button>
      )}
      {canCorrect && (
        <Button type="button" variant="outline" size="touch" disabled={busy} onClick={onCorrect}>
          Korrektur beantragen
        </Button>
      )}
      {status === 'unreadable' && unreadableActions}
      <Button
        type="button"
        variant="ghost"
        size="touch"
        className="text-destructive"
        disabled={busy}
        onClick={onDelete}
      >
        Löschen
      </Button>
    </div>
  );
}

/** The section's heading with the chain's state. */
function PanelHeading({ view }: { view: ClockDeviceView }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h3 id="clock-unsent-heading" className="text-sm font-semibold">
        Noch nicht übertragen
      </h3>
      <UnsentStatusBadge view={view} />
    </div>
  );
}

/** What the chain waits for or why it stopped, the order a running session needs, and its events. */
function ChainSummary({ view, openSessionSteps }: { view: ClockDeviceView; openSessionSteps: boolean }) {
  const onlyNotes = chainIsOnlyNotes(view);
  return (
    <>
      <p className="text-sm text-muted-foreground">{unsentChainReason(view)}</p>
      {openSessionSteps && <OpenSessionSteps timesWhere="unten" onlyNotes={onlyNotes} />}
      {/* An unreadable record in front has its own choices first: the notes wait behind it. */}
      {onlyNotes && unsentChainStatus(view) === 'correction' && !openSessionSteps && <NoteSteps />}
      <UnsentEventList view={view} />
    </>
  );
}

/** The correction request for the events `correction` holds, the ones the person chose to correct. */
function ChainCorrection({
  correction,
  noteDay,
  onClose,
  userId,
  removeFiled,
}: {
  /** The events the request covers, which leave the phone once it is filed; none of a chain that is only notes. */
  correction: ClockDeviceView['events'] | null;
  noteDay: string | undefined;
  onClose: () => void;
  userId: string | undefined;
  removeFiled: (events: ClockDeviceView['events']) => Promise<boolean>;
}) {
  return (
    <CorrectionDialog.Dialog
      open={correction !== null}
      onOpenChange={(open) => !open && onClose()}
      {...correctionPrefill(correction ?? [], noteDay)}
      preselectedUserId={userId}
      // The request is filed, and the form confirms it: only now do the session's kept events leave the phone,
      // and only for a request of this person on that day; an Admin or Büro may file one for someone else.
      onSuccess={async (_entries, filed) => {
        if (correction && coversSession(filed, userId, correction)) await removeFiled(correction);
      }}
    />
  );
}

/**
 * The events the open correction form covers, as the person saw them. A form opened on a chain that
 * became notes meanwhile closes for good: it shows times nobody can trust any more, and the panel
 * behind it says so and offers the form with the day alone.
 */
function useShownCorrection(onlyNotes: boolean) {
  const [correction, setCorrection] = useState<ClockDeviceView['events'] | null>(null);
  if (onlyNotes && correction && correction.length > 0) setCorrection(null);
  return { correction, setCorrection };
}

/** The sheet's section: every unsent event, what happens to it, and the person's choices. */
type UnsentPanelProps = {
  view: ClockDeviceView;
  /** The sheet's dismissal waits for a running request of the section (useReportPending). */
  onPendingChange?: ((pending: boolean) => void) | undefined;
};

function UnsentPanel({ view, onPendingChange }: UnsentPanelProps) {
  const { confirmed, readAt } = useClockState();
  const { perform, running, isPending, error } = useOutboxAction();
  const support = useCopyForSupport();
  // What each question saw when it opened: a deletion or a correction acts on exactly that, never on
  // events another tab settled or kept while it was open.
  const [deletion, setDeletion] = useState<ClockDeviceView['events'] | null>(null);
  const onlyNotes = chainIsOnlyNotes(view);
  const { correction, setCorrection } = useShownCorrection(onlyNotes);
  const status = unsentChainStatus(view);
  const chain = view.events.length > 0;
  const holder = clockHolder();
  const openSession = status !== 'pending' && chainSessionRuns(view, confirmed);
  const replacement = sessionReplacement(view, confirmed);

  /** Removes exactly `events`, the ones the person was shown; what stays goes on from the server's clock. */
  async function removeEvents(events: ClockDeviceView['events'], reason: RemovalReason): Promise<boolean> {
    return perform('delete', async () => {
      if (!holder) return;
      const ids = events.map((event) => event.operationId);
      const answer = await deleteUnsentTimeEvents(holder, ids, confirmed, reason, readAt);
      return answer === 'sending' ? TAP_STILL_SENDING : undefined;
    });
  }

  return (
    <section className="space-y-3 rounded-lg border bg-card p-3" aria-labelledby="clock-unsent-heading">
      <PanelHeading view={view} />
      {chain && <ChainSummary view={view} openSessionSteps={openSession && !replacement} />}
      {replacement && holder && (
        <ClockUnsentReplacement
          key={replacement.sessionId}
          replacement={replacement}
          organizationId={holder.organizationId}
          userId={holder.userId}
          busy={isPending}
          onFiled={(events) => removeEvents(events, 'filed').then(() => undefined)}
          onPendingChange={onPendingChange}
        />
      )}
      {chain && (
        <UnsentActions
          status={status}
          running={running}
          busy={isPending}
          canCorrect={!replacement && correctionOffered(view, confirmed)}
          onSend={() => void perform('send', sendUnsentNow)}
          onResend={() =>
            void perform('resend', async () => {
              if (holder) await resendRefusedTimeEvent(holder);
            })
          }
          // One correction request records one session on one day: the rest stays for its own.
          onCorrect={() => setCorrection(correctionScope(view))}
          unreadableActions={
            <UnreadableStopActions
              stopKey={view.events[0]?.operationId ?? ''}
              {...{ running, perform, support }}
              busy={isPending}
            />
          }
          onDelete={() => setDeletion(deletionScope(view))}
        />
      )}
      <SetAsideRecords records={view.setAside} busy={isPending} support={support} onDelete={setDeletion} />
      <ErrorText>{error ?? support.error}</ErrorText>
      <DeleteUnsentDialog
        asked={deletion && { ...view, events: deletion }}
        sessionRuns={openSession}
        onOpenChange={(open) => !open && setDeletion(null)}
        onConfirm={() => removeEvents(deletion ?? [], 'deleted')}
        pending={running === 'delete'}
        error={error}
      />
      <ChainCorrection
        correction={correction}
        noteDay={onlyNotes ? view.events[0]?.capturedAt : undefined}
        onClose={() => setCorrection(null)}
        userId={holder?.userId}
        removeFiled={(events) => removeEvents(events, 'filed')}
      />
    </section>
  );
}

/**
 * The clock's unsent events: a badge in the dock, the full section in the sheet. Renders nothing
 * while the phone holds none for the signed-in person.
 */
export default function ClockUnsentEvents({
  place,
  onPendingChange,
}: Pick<UnsentPanelProps, 'onPendingChange'> & { place: 'dock' | 'sheet' }) {
  const { unsent } = useClockState();
  if (!unsent) return null;
  return place === 'dock' ? (
    <UnsentStatusBadge view={unsent} />
  ) : (
    <UnsentPanel view={unsent} onPendingChange={onPendingChange} />
  );
}
