'use client';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-layout';
import { SavedAbsenceNote } from '@/components/zeiterfassung/saved-absence-note';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { Label } from '@/components/ui/label';
import { closedMonthsNote } from '@/components/zeiterfassung/closed-months-note';
import { cn, toLocalDateString } from '@/lib/utils';
import { AbsenceAffectedVisits } from '@/components/kalender/absence-affected-visits';

import type { SicknessReportCorrectionForm } from './use-sickness-report-correction-form';
import { SicknessAbsenceTypeSelect } from './sickness-absence-type-select';
import { savedSicknessContent } from './sickness-report-saved';
import {
  useSicknessReportRecordForm,
  type RecordedSickness,
  type SicknessReportRecordForm,
} from './use-sickness-report-record-form';

export function RecordSicknessDialog({
  recordId,
  onClose,
}: {
  recordId: string;
  onClose: (saved: boolean) => void;
}) {
  const form = useSicknessReportRecordForm(recordId);
  const { recorded, isSaving, evidenceRequired, setEvidenceRequired } = form;
  return (
    <DialogLayout
      dismissal={recorded ? 'saved' : undefined}
      open
      size="md"
      onOpenChange={(open) => !open && onClose(recorded !== null)}
      title="Krankmeldung erfassen"
      description={
        recorded
          ? 'Die Krankmeldung ist gespeichert.'
          : 'Für telefonische oder persönliche Meldungen. Es werden keine Krankheitsdetails erfasst.'
      }
      state={
        recorded
          ? {
              kind: 'ready',
              ...savedSicknessContent(<RecordedSicknessSummary recorded={recorded} />, () => onClose(true)),
            }
          : {
              kind: 'form',
              form: {
                kind: 'ready',
                onSubmit: form.handleSubmit,
                submit: {
                  label: 'Krankmeldung erfassen',
                  pending: isSaving,
                  pendingLabel: 'Wird gespeichert…',
                },
                error: form.error,
                sections: [
                  {
                    fields: (
                      <>
                        <SicknessReportFields mode="record" form={form} />
                        <div className="flex items-center gap-2">
                          <Checkbox
                            id="record-sickness-evidence"
                            checked={evidenceRequired}
                            onCheckedChange={(checked) => setEvidenceRequired(checked === true)}
                            disabled={isSaving}
                          />
                          <Label htmlFor="record-sickness-evidence" className="text-sm font-normal">
                            Nachweis erforderlich (Entscheidung des Betriebs)
                          </Label>
                        </div>
                      </>
                    ),
                  },
                ],
              },
            }
      }
    />
  );
}

function RecordedSicknessSummary({ recorded }: { recorded: RecordedSickness }) {
  const { report, vacationOverlap, closedMonths } = recorded;
  const closedNote = closedMonthsNote(closedMonths, 'office');
  return (
    <>
      {vacationOverlap && (
        <SavedAbsenceNote>
          Hinweis: Der Zeitraum überschneidet sich mit genehmigtem Urlaub. Der Urlaub bleibt bestehen, bis er
          in der Zeiterfassung storniert wird.
        </SavedAbsenceNote>
      )}
      {vacationOverlap === null && (
        <SavedAbsenceNote>
          Hinweis: Ob sich der Zeitraum mit genehmigtem Urlaub überschneidet, konnte nicht geprüft werden.
          Frag dazu bitte die Person, die Urlaub freigibt.
        </SavedAbsenceNote>
      )}
      {closedNote && <SavedAbsenceNote>{closedNote}</SavedAbsenceNote>}
      <AbsenceAffectedVisits
        absence={{
          employeeRecordId: report.employeeRecordId,
          startDate: report.startDate,
          endDate: report.endDate,
        }}
      />
    </>
  );
}

type ReportFields =
  | { mode: 'record'; form: SicknessReportRecordForm }
  | { mode: 'correct'; form: SicknessReportCorrectionForm };

export function SicknessReportFields({ mode, form }: ReportFields) {
  const { absenceType, setAbsenceType, isSaving, endKnown, setEndKnown, halfDay, setHalfDay, isSingleDay } =
    form;
  const prefix = mode + '-sickness';
  return (
    <>
      <Field density="form" label="Art" htmlFor={prefix + '-type'}>
        <SicknessAbsenceTypeSelect value={absenceType} onChange={setAbsenceType} disabled={isSaving} />
      </Field>
      <div className="flex items-center gap-2">
        <Checkbox
          id={prefix + '-end-known'}
          checked={endKnown}
          onCheckedChange={(checked) => setEndKnown(checked === true)}
          disabled={isSaving}
        />
        <Label htmlFor={prefix + '-end-known'} className="text-sm font-normal">
          {mode === 'record' ? 'Enddatum ist schon bekannt' : 'Enddatum ist bekannt'}
        </Label>
      </div>

      <ReportDates prefix={prefix} form={form} />
      {!endKnown && mode === 'record' && (
        <p className="text-xs text-muted-foreground">Ohne Enddatum gilt die Meldung bis auf Weiteres.</p>
      )}
      {endKnown && (
        <div className="flex items-center gap-2">
          <Checkbox
            id={prefix + '-half-day'}
            checked={halfDay && isSingleDay}
            onCheckedChange={(checked) => setHalfDay(checked === true)}
            disabled={isSaving || !isSingleDay}
          />
          <Label
            htmlFor={prefix + '-half-day'}
            className={cn('text-sm font-normal', !isSingleDay && 'text-muted-foreground')}
          >
            Halbtägig
            {!isSingleDay && ' – nur bei einem einzelnen Tag'}
          </Label>
        </div>
      )}
    </>
  );
}

function ReportDates({ prefix, form }: { prefix: string; form: ReportFields['form'] }) {
  const { startDate, setStartDate, endDate, setEndDate, endKnown, isSaving } = form;
  const { fieldErrors } = form;
  const start = (
    <Field density="form" label="Ab" htmlFor={prefix + '-start'} required error={fieldErrors?.start}>
      <DatePicker
        ariaLabel="Ab"
        value={startDate ? new Date(`${startDate}T00:00:00`) : undefined}
        onChange={(date) => {
          const next = date ? toLocalDateString(date) : '';
          setStartDate(next);
          if (next && endKnown && (!endDate || endDate < next)) {
            setEndDate(next);
          }
        }}
        disabled={isSaving}
      />
    </Field>
  );
  if (!endKnown) return start;
  return (
    <FormPair>
      {start}
      <Field density="form" label="Bis" htmlFor={prefix + '-end'} required error={fieldErrors?.end}>
        <DatePicker
          ariaLabel="Bis"
          value={endDate ? new Date(`${endDate}T00:00:00`) : undefined}
          onChange={(date) => setEndDate(date ? toLocalDateString(date) : '')}
          disabled={isSaving}
        />
      </Field>
    </FormPair>
  );
}
