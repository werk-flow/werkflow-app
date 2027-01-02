'use client';

import { useState, type FormEvent } from 'react';

import { SettingsFormActions } from '@/components/settings/settings-form-actions';
import {
  ALLOWANCE_FIELDS,
  ALLOWANCE_OFF,
  ALLOWANCE_START,
  ALLOWANCE_GROUP,
  ALLOWANCE_NOTE,
  ALLOWANCE_READ_GROUP,
  ALLOWANCE_SUBMIT,
  AllowanceFields,
  DatedChangeFields,
  DatedHistory,
  HistoryEntry,
} from '@/components/settings/time-settings-parts';
import type { FormGroupProps } from '@/components/shared/form-body';
import { useBanner } from '@/components/ui/banner';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useStandbyDate } from '@/components/settings/standby-rule-card';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import { centsToEuroInput, parseEuroCents } from '@/lib/price-catalog/money';
import {
  STANDBY_ALLOWANCE_MAX_CENTS,
  type StandbyAllowanceUnit,
} from '@/lib/time-accounts/standby-allowance';
import { saveStandbyAllowance } from '@/lib/time-accounts/standby-allowance-actions';
import type {
  StandbyAllowanceHistoryLine,
  StandbyAllowanceSettings,
} from '@/lib/time-accounts/standby-allowance-read';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { formatBerlinDateTime, formatGermanDate, toLocalDateString } from '@/lib/utils';
import { AMOUNT_KIND } from '@/lib/ui/amount-input';

const UNIT_LABELS = { week: 'pro Woche', shift: 'pro Schicht' } as const satisfies Record<
  StandbyAllowanceUnit,
  string
>;

const ERROR_MESSAGES = {
  forbidden: 'Nur der Admin kann die Pauschale ändern.',
  invalid_input: 'Bitte prüfe Betrag und Einheit.',
  invalid_date: 'Bitte wähle ein gültiges Datum.',
  organization_changed: 'Inzwischen ist eine andere Organisation aktiv. Lade die Seite neu.',
  period_closed:
    'In diesem Zeitraum ist ein Monat abgeschlossen. Wähle ein Datum nach dem letzten abgeschlossenen Monat.',
  no_changes: 'Ab diesem Datum gilt die Pauschale schon so.',
  settings_changed:
    'Die Pauschale wurde gerade woanders geändert. Lade die Seite neu und versuche es erneut.',
  history_full: 'Der Verlauf ist voll: Er fasst höchstens 500 Einträge. Der Support hilft dir gern weiter.',
  update_failed: 'Die Bereitschaftspauschale konnte nicht gespeichert werden.',
} satisfies Record<string, string>;

const FIELD = {
  unit: 'standby-allowance-unit',
  amount: 'standby-allowance-amount',
  date: 'standby-allowance-effective-from',
} as const;

/** The refusals another date answers. */
const DATE_REFUSALS: readonly string[] = ['invalid_date', 'period_closed'];

function valueLabel(value: StandbyAllowanceHistoryLine['value']): string {
  return value ? `${formatScreenEuroCents(value.amountCents)} ${UNIT_LABELS[value.unit]}` : ALLOWANCE_OFF;
}

function AllowanceHistoryEntry({ line }: { line: StandbyAllowanceHistoryLine }) {
  return (
    <HistoryEntry
      change={`Ab ${formatGermanDate(line.effectiveFrom)}: ${valueLabel(line.value)}`}
      record={`Vorher: ${valueLabel(line.previousValue)}. Geändert von ${line.recordedByName ?? 'einem früheren Mitglied'} am ${formatBerlinDateTime(line.recordedAt)}.`}
    />
  );
}

type UnitChoice = StandbyAllowanceUnit | 'off';

const toUnitChoice = (value: string): UnitChoice => (value === 'week' || value === 'shift' ? value : 'off');

type FormErrors = Partial<Record<(typeof FIELD)[keyof typeof FIELD], string | undefined>>;

/** The typed values as the action takes them, or the errors that keep them from it. */
function readForm(
  unit: UnitChoice,
  amount: string,
  effectiveFrom: Date | undefined,
): { errors: FormErrors; amountCents: number | null } {
  const amountCents = unit === 'off' ? null : (parseEuroCents(amount, STANDBY_ALLOWANCE_MAX_CENTS) ?? null);
  return {
    amountCents,
    errors: {
      [FIELD.amount]:
        unit !== 'off' && !amountCents
          ? 'Gib den Betrag in Euro ein, zum Beispiel 100,00 (höchstens 10.000,00).'
          : undefined,
      [FIELD.date]: effectiveFrom ? undefined : 'Bitte wähle, ab wann die Pauschale gilt.',
    },
  };
}

function savedMessage(effectiveFrom: string, unit: UnitChoice, amountCents: number | null): string {
  const value =
    unit === 'off' || amountCents === null
      ? 'Bereitschaftspauschale aus'
      : `Bereitschaftspauschale ${formatScreenEuroCents(amountCents)} ${UNIT_LABELS[unit]}`;
  return `Ab ${formatGermanDate(effectiveFrom)}: ${value}.`;
}

function AllowanceChange({
  unit,
  onUnitChange,
  amount,
  onAmountChange,
  effectiveFrom,
  onDateChange,
  errors,
}: {
  unit: UnitChoice;
  onUnitChange: (unit: UnitChoice) => void;
  amount: string;
  onAmountChange: (amount: string) => void;
  effectiveFrom: Date | undefined;
  onDateChange: (date: Date | undefined) => void;
  errors: FormErrors;
}) {
  return (
    <AllowanceFields
      unit={
        <Field density="form" label={ALLOWANCE_FIELDS.unit.label} required htmlFor={FIELD.unit}>
          <Select value={unit} onValueChange={(value) => onUnitChange(toUnitChoice(value))}>
            <SelectTrigger id={FIELD.unit}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="week">Pro Woche</SelectItem>
              <SelectItem value="shift">Pro Schicht</SelectItem>
              <SelectItem value="off">{ALLOWANCE_OFF}</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      }
      amount={
        unit === 'off' ? null : (
          <Field
            density="form"
            label={ALLOWANCE_FIELDS.amount.label}
            required
            htmlFor={FIELD.amount}
            error={errors[FIELD.amount]}
          >
            <Input
              kind={AMOUNT_KIND}
              id={FIELD.amount}
              placeholder="100,00"
              value={amount}
              onChange={(event) => onAmountChange(event.target.value)}
            />
          </Field>
        )
      }
      date={
        <Field
          density="form"
          label={ALLOWANCE_FIELDS.date.label}
          required
          htmlFor={FIELD.date}
          error={errors[FIELD.date]}
        >
          <DatePicker id={FIELD.date} ariaLabel="Gilt ab" value={effectiveFrom} onChange={onDateChange} />
        </Field>
      }
    />
  );
}

type AllowanceFormProps = Pick<StandbyAllowanceProps, 'settings' | 'organizationId'>;

/** A new history replaces the draft. The pending save and its answer belong to the organization. */
function StandbyAllowanceForm(props: AllowanceFormProps) {
  const { run, isPending } = useServerAction(saveStandbyAllowance);
  const [failure, setFailure] = useState<string | null>(null);
  return (
    <AllowanceDraft
      key={props.settings.ruleCount}
      settings={props.settings}
      organizationId={props.organizationId}
      run={run}
      isPending={isPending}
      failure={failure}
      setFailure={setFailure}
    />
  );
}

function AllowanceDraft({
  settings,
  organizationId,
  run,
  isPending,
  failure,
  setFailure,
}: AllowanceFormProps & {
  run: typeof saveStandbyAllowance;
  isPending: boolean;
  failure: string | null;
  setFailure: (message: string | null) => void;
}) {
  const { showBanner } = useBanner();
  const [unit, setUnit] = useState<UnitChoice>(settings.today?.unit ?? 'week');
  const [amount, setAmount] = useState(centsToEuroInput(settings.today?.amountCents ?? null));
  const { effectiveFrom, setEffectiveFrom, refuseDate } = useStandbyDate(
    settings.todayDate,
    FIELD.date,
    setFailure,
  );
  const [errors, setErrors] = useState<FormErrors>({});

  const refuse = (error: string) => {
    const message = describeFailure(error, ERROR_MESSAGES, ERROR_MESSAGES.update_failed);
    if (!DATE_REFUSALS.includes(error)) return setFailure(message);
    refuseDate(message, (reason) => setErrors({ [FIELD.date]: reason }));
  };
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isPending) return;
    const form = readForm(unit, amount, effectiveFrom);
    setErrors(form.errors);
    if (focusFirstInvalidField(form.errors) || !effectiveFrom) return;
    setFailure(null);
    try {
      const result = await run({
        organizationId,
        amountCents: form.amountCents,
        unit: unit === 'off' ? null : unit,
        effectiveFrom: toLocalDateString(effectiveFrom),
        expectedRuleCount: settings.ruleCount,
      });
      if (!result.success) return refuse(result.error);
      // The action's response renders the route with the new change in the history.
      showBanner({
        message: savedMessage(toLocalDateString(effectiveFrom), unit, form.amountCents),
        variant: 'success',
      });
    } catch {
      setFailure(ERROR_MESSAGES.update_failed);
    }
  };

  return (
    <form onSubmit={handleSubmit} aria-label="Bereitschaftspauschale ändern" noValidate>
      <DatedChangeFields note={ALLOWANCE_NOTE}>
        <AllowanceChange
          unit={unit}
          onUnitChange={setUnit}
          amount={amount}
          onAmountChange={setAmount}
          effectiveFrom={effectiveFrom}
          onDateChange={(date) => {
            setEffectiveFrom(date);
            if (date) setErrors((current) => ({ ...current, [FIELD.date]: undefined }));
          }}
          errors={errors}
        />
      </DatedChangeFields>
      <SettingsFormActions
        label={ALLOWANCE_SUBMIT.label}
        pending={isPending}
        pendingLabel="Speichert…"
        failure={failure}
      />
    </form>
  );
}

type StandbyAllowanceProps = {
  settings: StandbyAllowanceSettings;
  /** The organization the page was rendered for; the save names it. */
  organizationId: string;
  canEdit: boolean;
};

/**
 * The Bereitschaftspauschale (docs/features/time-tracking.md,
 * „Bereitschaftspauschale“): the amount in force today, every change with who
 * made it and the amount before, and for the Admin the form for the next
 * change. Büro reads it.
 */
export function standbyAllowanceGroup({
  settings,
  organizationId,
  canEdit,
}: StandbyAllowanceProps): FormGroupProps<typeof ALLOWANCE_GROUP.id> {
  const { lines } = settings;
  const content = (
    <>
      <DatedHistory
        today={valueLabel(settings.today)}
        label="Verlauf der Bereitschaftspauschale"
        start={ALLOWANCE_START}
      >
        {lines.length > 0 && lines.map((line) => <AllowanceHistoryEntry key={line.id} line={line} />)}
      </DatedHistory>
      {canEdit && (
        <StandbyAllowanceForm key={organizationId} settings={settings} organizationId={organizationId} />
      )}
    </>
  );
  return { ...(canEdit ? ALLOWANCE_GROUP : ALLOWANCE_READ_GROUP), state: { kind: 'read', content } };
}
