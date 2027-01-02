'use client';

import { useState } from 'react';

import { SicknessAbsenceTypeSelect } from '@/components/mitarbeiter/sickness-absence-type-select';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { Field } from '@/components/ui/field';
import { useServerAction } from '@/hooks/use-server-action';
import { reportOwnSickness, type CreateSicknessReportResult } from '@/lib/sickness/actions';
import { SICKNESS_ERROR_MESSAGES, type SicknessAbsenceType } from '@/lib/sickness/types';
import { closedMonthsNote } from '@/components/zeiterfassung/closed-months-note';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { describeFailure } from '@werkflow/copy/action-messages';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { AbsenceCheckbox, AbsenceDateField, HalfDayCheckbox } from './absence-form-fields';
import type { OwnAbsenceDialogProps } from './own-absence-dialogs';
import { ownSicknessSaved } from './sickness-section-saved';

type OwnSicknessReportDateErrors = {
  start?: string | undefined;
  end?: string | undefined;
};

/** The start and end errors of a report; an end before the start is the range error. */
function sicknessReportDateErrors(
  startDate: string,
  endKnown: boolean,
  endDate: string,
): { start: string | undefined; end: string | undefined } {
  const startError = startDate ? undefined : 'Bitte wähle ein Datum aus.';
  const endError =
    endKnown && !endDate
      ? 'Bitte wähle ein Datum aus.'
      : endKnown && endDate < startDate
        ? SICKNESS_ERROR_MESSAGES.invalid_range
        : undefined;
  return { start: startError, end: endError };
}

function sicknessReportFailure(error: string): string {
  return describeFailure(error, SICKNESS_ERROR_MESSAGES, 'Die Meldung konnte nicht gespeichert werden.');
}

const VACATION_OVERLAP_NOTE =
  'Hinweis: Der Zeitraum überschneidet sich mit genehmigtem Urlaub. Dein Büro entscheidet, wie damit umgegangen wird.';
const VACATION_UNCHECKED_NOTE =
  'Hinweis: Ob sich der Zeitraum mit genehmigtem Urlaub überschneidet, konnte nicht geprüft werden. Frag dazu bitte im Büro nach.';

/**
 * What the person should know about a saved report. Informational only: the
 * office decides any consequence.
 */
function savedReportNotes({
  vacationOverlap,
  closedMonths,
}: Extract<CreateSicknessReportResult, { success: true }>): string[] {
  const vacationNote =
    vacationOverlap === null ? VACATION_UNCHECKED_NOTE : vacationOverlap ? VACATION_OVERLAP_NOTE : null;
  return [vacationNote, closedMonthsNote(closedMonths, 'own')].filter((note) => note !== null);
}

type OwnSicknessReportForm = ReturnType<typeof useOwnSicknessReportForm>;

/** The report's values, their checks and the save; `savedNotes` holds what the person reads after it. */
function useOwnSicknessReportForm(onClose: (saved: boolean) => void) {
  const todayIso = getBusinessTodayIso();
  const [absenceType, setAbsenceType] = useState<SicknessAbsenceType>('krankheit');
  const [startDate, setStartDate] = useState<string>(todayIso);
  const [endKnown, setEndKnown] = useState(false);
  const [endDate, setEndDate] = useState<string>(todayIso);
  const [halfDay, setHalfDay] = useState(false);
  const { run: runSave, isPending: isSaving } = useServerAction(reportOwnSickness);
  const [error, setError] = useState<string | null>(null);
  // The dialog stays open on these until the person acknowledges them.
  const [savedNotes, setSavedNotes] = useState<string[]>([]);
  const [dateErrors, setDateErrors] = useState<OwnSicknessReportDateErrors>({});

  const isSingleDay = endKnown && startDate === endDate;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setError(null);

    const { start: startError, end: endError } = sicknessReportDateErrors(startDate, endKnown, endDate);
    setDateErrors({ start: startError, end: endError });
    if (focusFirstInvalidField({ 'sickness-start-date': startError, 'sickness-end-date': endError })) return;

    try {
      const result = await runSave({
        absenceType,
        startDate,
        endDate: endKnown ? endDate : null,
        dayPortion: halfDay && isSingleDay ? 'half_day' : 'full',
      });
      if (result.success) {
        const notes = savedReportNotes(result);
        if (notes.length > 0) setSavedNotes(notes);
        else onClose(true);
      } else {
        setError(sicknessReportFailure(result.error));
      }
    } catch {
      setError('Die Meldung konnte nicht gespeichert werden.');
    }
  };

  return {
    absenceType,
    setAbsenceType,
    startDate,
    setStartDate,
    endKnown,
    setEndKnown,
    endDate,
    setEndDate,
    halfDay,
    setHalfDay,
    isSingleDay,
    isSaving,
    error,
    dateErrors,
    savedNotes,
    handleSubmit,
  };
}

function OwnSicknessReportFields({ form }: { form: OwnSicknessReportForm }) {
  const { startDate, setStartDate, endKnown, endDate, setEndDate, isSaving, dateErrors } = form;
  return (
    <>
      <Field density="form" label="Art" htmlFor="sickness-type">
        <SicknessAbsenceTypeSelect
          value={form.absenceType}
          onChange={form.setAbsenceType}
          disabled={isSaving}
        />
      </Field>
      <AbsenceDateField
        id="sickness-start-date"
        label="Ab"
        value={startDate}
        onChange={(next) => {
          setStartDate(next);
          if (next && endKnown && (!endDate || endDate < next)) setEndDate(next);
        }}
        error={dateErrors.start}
        disabled={isSaving}
      />
      <AbsenceCheckbox
        id="sickness-end-known"
        label="Enddatum ist schon bekannt"
        checked={endKnown}
        onChange={form.setEndKnown}
        disabled={isSaving}
      />
      {endKnown ? (
        <>
          <AbsenceDateField
            id="sickness-end-date"
            label="Bis"
            value={endDate}
            onChange={setEndDate}
            error={dateErrors.end}
            disabled={isSaving}
          />
          <HalfDayCheckbox
            id="sickness-half-day"
            label="Halbtägig"
            isSingleDay={form.isSingleDay}
            checked={form.halfDay}
            onChange={form.setHalfDay}
            disabled={isSaving}
          />
        </>
      ) : (
        <p className="text-xs text-muted-foreground">
          Ohne Enddatum gilt die Meldung bis auf Weiteres. Du kannst das Enddatum später nachtragen.
        </p>
      )}
    </>
  );
}

export function OwnSicknessReportDialog({ open, onOpenChange }: OwnAbsenceDialogProps) {
  const onClose = (wasSaved: boolean) => onOpenChange(false, wasSaved);
  const form = useOwnSicknessReportForm(onClose);
  const { savedNotes } = form;
  const isSaved = savedNotes.length > 0;
  return (
    <DialogLayout
      dismissal={isSaved ? 'saved' : undefined}
      open={open}
      size="md"
      onOpenChange={(next) => !next && onClose(isSaved)}
      title="Krank melden"
      description={
        isSaved
          ? 'Deine Krankmeldung ist gespeichert.'
          : 'Dein Betrieb wird informiert. Es werden keine Krankheitsdetails abgefragt – bitte gib keine Diagnose an.'
      }
      state={
        isSaved
          ? { kind: 'ready', ...ownSicknessSaved(savedNotes, () => onClose(true)) }
          : {
              kind: 'form',
              form: {
                kind: 'ready',
                onSubmit: (event) => void form.handleSubmit(event),
                submit: { label: 'Krank melden', pending: form.isSaving, pendingLabel: 'Wird gemeldet…' },
                error: form.error,
                sections: [{ fields: <OwnSicknessReportFields form={form} /> }],
              },
            }
      }
    />
  );
}
