'use client';

import { useState, useLayoutEffect } from 'react';

import { useBanner } from '@/components/ui/banner';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-layout';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { logError } from '@/lib/logging';
import { endSchoolDay } from '@/lib/personnel/school-day-actions';
import {
  describeSchoolDay,
  SCHOOL_DAY_ERROR_MESSAGES,
  SCHOOL_WEEKDAYS,
  type SchoolDay,
} from '@/lib/personnel/school-days';
import { WEEKDAY_LABELS } from '@/lib/personnel/schedule';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { toLocalDateString } from '@/lib/utils';

import {
  SCHOOL_DAY_KIND_LABELS,
  useAddSchoolDayForm,
  type AddSchoolDayForm,
  type SchoolDayFormKind,
} from './use-add-school-day-form';

function isKind(value: string): value is SchoolDayFormKind {
  return Object.hasOwn(SCHOOL_DAY_KIND_LABELS, value);
}

function SchoolDateField({
  id,
  label,
  value,
  onChange,
  error,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
  disabled: boolean;
}) {
  return (
    <Field density="form" label={label} htmlFor={id} required error={error}>
      <DatePicker
        ariaLabel={label}
        value={value ? new Date(`${value}T00:00:00`) : undefined}
        onChange={(date) => onChange(date ? toLocalDateString(date) : '')}
        disabled={disabled}
      />
    </Field>
  );
}

/** Records a weekly school day or a block for one apprentice. */
export function AddSchoolDayDialog({
  recordId,
  onClose,
}: {
  recordId: string;
  onClose: (saved: boolean) => void;
}) {
  const form = useAddSchoolDayForm(recordId, onClose);
  return (
    <DialogLayout
      open
      size="md"
      onOpenChange={(open) => !open && onClose(false)}
      title="Berufsschule erfassen"
      description="An diesen Tagen gilt das normale Tagesziel als erfüllt. Abgeschlossene Monate bleiben unverändert."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          sections: [
            {
              fields: (
                <>
                  <SchoolDayKindFields form={form} />
                  <SchoolDayPeriodFields form={form} />
                </>
              ),
            },
          ],
          onSubmit: form.handleSubmit,
          submit: {
            label: 'Berufsschule speichern',
            pending: form.isPending,
            pendingLabel: 'Wird gespeichert…',
          },
          error: form.error,
        },
      }}
    />
  );
}

function SchoolDayKindFields({ form }: { form: AddSchoolDayForm }) {
  const { kind, setKind, weekday, setWeekday, isPending } = form;
  return (
    <>
      <Field density="form" label="Art" htmlFor="school-day-kind">
        <Select
          value={kind}
          onValueChange={(next) => {
            if (isKind(next)) setKind(next);
          }}
          disabled={isPending}
        >
          <SelectTrigger id="school-day-kind" aria-label="Art">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(SCHOOL_DAY_KIND_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {kind === 'weekday' && (
        <Field density="form" label="Wochentag" htmlFor="school-day-weekday">
          <Select
            value={String(weekday)}
            onValueChange={(next) => setWeekday(Number(next))}
            disabled={isPending}
          >
            <SelectTrigger id="school-day-weekday" aria-label="Wochentag">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SCHOOL_WEEKDAYS.map((day) => (
                <SelectItem key={day} value={String(day)}>
                  {WEEKDAY_LABELS[day]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
    </>
  );
}

function SchoolDayPeriodFields({ form }: { form: AddSchoolDayForm }) {
  const { kind, startDate, setStartDate, endKnown, setEndKnown, endDate, setEndDate, needsEnd } = form;
  const { fieldErrors, isPending } = form;
  const start = (
    <SchoolDateField
      id="school-day-start"
      label={kind === 'block' ? 'Erster Schultag' : 'Ab'}
      value={startDate}
      onChange={setStartDate}
      error={fieldErrors?.start}
      disabled={isPending}
    />
  );
  return (
    <>
      {kind === 'weekday' && (
        <div className="flex items-center gap-2">
          <Checkbox
            id="school-day-end-known"
            checked={endKnown}
            onCheckedChange={(checked) => setEndKnown(checked === true)}
            disabled={isPending}
          />
          <Label htmlFor="school-day-end-known" className="text-sm font-normal">
            Enddatum ist schon bekannt
          </Label>
        </div>
      )}
      {needsEnd ? (
        <FormPair>
          {start}
          <SchoolDateField
            id="school-day-end"
            label={kind === 'block' ? 'Letzter Schultag' : 'Bis'}
            value={endDate}
            onChange={setEndDate}
            error={fieldErrors?.end}
            disabled={isPending}
          />
        </FormPair>
      ) : (
        <>
          {start}
          <p className="text-xs text-muted-foreground">
            Ohne Enddatum gilt der Schultag jede Woche bis auf Weiteres.
          </p>
        </>
      )}
    </>
  );
}

const END_DATE_FAILURES = ['invalid_range', 'school_day_end_not_earlier', 'period_closed', 'invalid_dates'];
const END_DATE_FAILED = 'Das Enddatum konnte nicht gespeichert werden.';

/** Ends a weekly school day on its last day, e.g. after a change of class. */
export function EndSchoolDayDialog({
  schoolDay,
  onClose,
}: {
  schoolDay: SchoolDay;
  onClose: (saved: boolean) => void;
}) {
  const { showBanner } = useBanner();
  const todayIso = getBusinessTodayIso();
  const [endDate, setEndDate] = useState(todayIso > schoolDay.startDate ? todayIso : schoolDay.startDate);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string>();
  useLayoutEffect(() => {
    if (refusal) focusFirstInvalidField({ 'school-day-last': refusal });
  }, [refusal]);
  const { run, isPending } = useServerAction(endSchoolDay);
  const endError = endDate ? undefined : 'Bitte wähle ein Datum aus.';

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isPending) return;
    setError(null);
    setRefusal(undefined);
    setAttempted(true);
    if (focusFirstInvalidField({ 'school-day-last': endError })) return;
    try {
      const result = await run({ schoolDayId: schoolDay.id, endDate });
      if (!result.success) {
        const message = describeFailure(result.error, SCHOOL_DAY_ERROR_MESSAGES, END_DATE_FAILED);
        if (END_DATE_FAILURES.includes(result.error)) setRefusal(message);
        else setError(message);
        return;
      }
      showBanner({ variant: 'success', message: 'Das Enddatum wurde gespeichert.' });
      onClose(true);
    } catch (submitError) {
      logError('EndSchoolDayDialog: save failed', submitError);
      setError(END_DATE_FAILED);
    }
  };

  return (
    <DialogLayout
      open
      size="md"
      onOpenChange={(open) => !open && onClose(false)}
      title="Enddatum setzen"
      description={`${describeSchoolDay(schoolDay)}.`}
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          sections: [
            {
              fields: (
                <SchoolDateField
                  id="school-day-last"
                  label="Letzter Tag der Regel"
                  value={endDate}
                  onChange={(next) => {
                    setRefusal(undefined);
                    setEndDate(next);
                  }}
                  error={attempted ? (endError ?? refusal) : undefined}
                  disabled={isPending}
                />
              ),
            },
          ],
          onSubmit: handleSubmit,
          submit: { label: 'Enddatum speichern', pending: isPending, pendingLabel: 'Wird gespeichert…' },
          error,
        },
      }}
    />
  );
}
