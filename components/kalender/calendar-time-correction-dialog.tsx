'use client';

import { useRef, useState } from 'react';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import { isEntryInClosedPeriod } from '@/lib/time-tracking/closed-period-dates';
import { useClosedTimePeriods } from '@/components/zeiterfassung/use-closed-time-periods';
import type { CalendarBoardRow } from '@/lib/calendar/board';
import { useBanner } from '@/components/ui/banner';
import { useServerAction } from '@/hooks/use-server-action';
import { submitTimeCorrection } from '@/lib/time-corrections/actions';
import {
  calendarCorrectionBoundaries,
  type CalendarTimeCorrectionDraft,
} from '@/lib/time-corrections/calendar-draft';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { formatBerlin } from '@/lib/utils';
import type { CorrectionOperation } from '@/components/correction-operation';
import { EntryFact, EntryFacts } from '@/components/zeiterfassung/entry-facts';
import { sendCalendarTimeCorrection } from './calendar-time-correction-send';
import { getEntryLabel } from './entry-details-labels';

/** Whether a boundary's old or new time falls into a closed period. */
function correctionTouchesClosedPeriod(
  boundaries: NonNullable<ReturnType<typeof calendarCorrectionBoundaries>>,
  closedPeriods: ReturnType<typeof useClosedTimePeriods>,
): boolean {
  return boundaries.some(
    (boundary) =>
      isEntryInClosedPeriod(
        { timestamp: boundary.originalTimestamp, entryType: boundary.entryType },
        closedPeriods,
      ) ||
      isEntryInClosedPeriod({ timestamp: boundary.timestamp, entryType: boundary.entryType }, closedPeriods),
  );
}

type CalendarTimeCorrectionDialogProps = {
  organizationId: string;
  draft: CalendarTimeCorrectionDraft;
  rows: readonly CalendarBoardRow[];
  onClose: () => void;
  onSubmitted: () => void;
};

/** The dialog's state and its one submit: the checks, the correction write and its answer. */
function useTimeCorrectionSubmit({
  organizationId,
  draft,
  rows,
  onClose,
  onSubmitted,
}: CalendarTimeCorrectionDialogProps) {
  const { showBanner } = useBanner();
  const closedPeriods = useClosedTimePeriods(organizationId);
  const people = rows.flatMap((row) =>
    row.userId ? [{ employeeRecordId: row.employeeRecordId, userId: row.userId, name: row.displayName }] : [],
  );
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const { run: runSubmit, isPending: submitting } = useServerAction(submitTimeCorrection);
  const [uncertain, setUncertain] = useState(false);
  // One operation per draft, with the reason that may have been saved under
  // it: a retry after a lost response replays the saved request, and a reason
  // edited since then must not pass as saved.
  const operationRef = useRef<CorrectionOperation | null>(null);
  const first = draft.sourceEntries[0];
  const subject = people.find((person) => person.userId === first?.userId);
  const targetUserId = draft.updates.find((update) => update.newUserId)?.newUserId ?? first?.userId;
  const target = people.find((person) => person.userId === targetUserId);
  const submit = async () => {
    if (!subject || submitting) return;
    const nextReasonError =
      reason.trim().length < 3 ? 'Bitte gib einen Grund mit mindestens drei Zeichen an.' : undefined;
    setReasonError(nextReasonError ?? null);
    if (focusFirstInvalidField({ 'calendar-correction-reason': nextReasonError })) return;
    const boundaries = calendarCorrectionBoundaries(draft, people);
    if (!boundaries) {
      setError(
        'Dieser Block kann gerade nicht korrigiert werden. Bitte prüfe offene Korrekturen in der Zeiterfassung.',
      );
      return;
    }
    if (correctionTouchesClosedPeriod(boundaries, closedPeriods)) {
      setError(SHARED_FAILURE_MESSAGES.period_closed);
      return;
    }
    setError(null);
    try {
      const answer = await sendCalendarTimeCorrection(
        operationRef,
        {
          organizationId,
          subjectEmployeeRecordId: subject.employeeRecordId,
          kind: targetUserId === first?.userId ? 'edit' : 'reassign',
          reason,
          source: null,
          proposedFacts: [],
          calendarAdjustment: boundaries,
        },
        runSubmit,
      );
      setUncertain(false);
      if (answer.kind === 'failed') {
        setError(answer.message);
        return;
      }
      // The move is saved either way; the board shows it.
      onSubmitted();
      if (answer.kind === 'earlier-version-saved') {
        setError(answer.message);
        return;
      }
      showBanner({ variant: 'success', message: answer.message });
      onClose();
    } catch {
      setUncertain(true);
      setError('Die Antwort ist ausgeblieben. Du kannst denselben Antrag erneut senden.');
    }
  };
  const changeReason = (next: string) => {
    setReason(next);
    setReasonError(null);
  };
  return { reason, changeReason, error, reasonError, submitting, uncertain, subject, target, submit };
}

/** What stands now in grey, then what the correction makes of it. */
function BeforeAfter({ before, after }: { before: string; after: string }) {
  return (
    <>
      <span className="text-muted-foreground">{before} →</span> {after}
    </>
  );
}

export function CalendarTimeCorrectionDialog(props: CalendarTimeCorrectionDialogProps) {
  const { draft, onClose } = props;
  const { reason, changeReason, error, reasonError, submitting, uncertain, subject, target, submit } =
    useTimeCorrectionSubmit(props);
  return (
    <DialogLayout
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      size="xl"
      title="Arbeitszeit korrigieren"
      description="Die Verschiebung wird als Korrektur gespeichert. Eigene Zeiten benötigen die Freigabe einer zweiten Person."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          sections: [
            {
              fields: (
                <>
                  <EntryFacts>
                    {subject && (
                      <EntryFact label="Mitarbeiter">
                        {target && target.userId !== subject.userId ? (
                          <BeforeAfter before={subject.name} after={target.name} />
                        ) : (
                          subject.name
                        )}
                      </EntryFact>
                    )}
                    {draft.updates.map((update) => {
                      const original = draft.sourceEntries.find((entry) => entry.id === update.entryId);
                      return (
                        original && (
                          <EntryFact key={update.entryId} label={getEntryLabel(original)}>
                            <BeforeAfter
                              before={formatBerlin(original.timestamp, 'shortDateTime')}
                              after={formatBerlin(update.newTimestamp, 'shortDateTime')}
                            />
                          </EntryFact>
                        )
                      );
                    })}
                  </EntryFacts>
                  <Field
                    density="form"
                    label="Grund"
                    htmlFor="calendar-correction-reason"
                    required
                    error={reasonError}
                  >
                    <Textarea
                      value={reason}
                      onChange={(event) => changeReason(event.target.value)}
                      maxLength={2000}
                      disabled={submitting || uncertain}
                    />
                  </Field>
                </>
              ),
            },
          ],
          onSubmit: () => void submit(),
          submit: {
            label: 'Korrektur einreichen',
            pending: submitting,
            ...(!subject && {
              blockedReason: 'Person ist im geladenen Kalender nicht mehr verfügbar.',
            }),
          },
          error,
        },
      }}
    />
  );
}
