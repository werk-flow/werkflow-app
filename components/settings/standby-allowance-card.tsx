'use client';

import { useState, type FormEvent } from 'react';

import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InlinePending } from '@/components/ui/inline-pending';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useSuggestedDate } from '@/components/zeiterfassung/time-account-date-field';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { formatEuroCents } from '@/lib/document-rendering/format';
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

function valueLabel(value: StandbyAllowanceHistoryLine['value']): string {
  return value ? `${formatEuroCents(value.amountCents)} ${UNIT_LABELS[value.unit]}` : 'Aus';
}

function AllowanceHistoryLine({ line }: { line: StandbyAllowanceHistoryLine }) {
  return (
    <li className="py-2">
      <span className="font-medium">
        Ab {formatGermanDate(line.effectiveFrom)}: {valueLabel(line.value)}
      </span>
      <span className="block text-muted-foreground">
        Vorher: {valueLabel(line.previousValue)}. Geändert von{' '}
        {line.recordedByName ?? 'einem früheren Mitglied'} am {formatBerlinDateTime(line.recordedAt)}.
      </span>
    </li>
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
      : `Bereitschaftspauschale ${formatEuroCents(amountCents)} ${UNIT_LABELS[unit]}`;
  return `Ab ${formatGermanDate(effectiveFrom)}: ${value}.`;
}

function StandbyAllowanceFields({
  unit,
  onUnitChange,
  amount,
  onAmountChange,
  effectiveFrom,
  onEffectiveFromChange,
  errors,
}: {
  unit: UnitChoice;
  onUnitChange: (unit: UnitChoice) => void;
  amount: string;
  onAmountChange: (amount: string) => void;
  effectiveFrom: Date | undefined;
  onEffectiveFromChange: (date: Date | undefined) => void;
  errors: FormErrors;
}) {
  return (
    <CardContent className="grid gap-4 sm:grid-cols-3">
      <Field label="Pauschale" htmlFor={FIELD.unit} required>
        <Select value={unit} onValueChange={(value) => onUnitChange(toUnitChoice(value))}>
          <SelectTrigger id={FIELD.unit}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="week">Pro Woche</SelectItem>
            <SelectItem value="shift">Pro Schicht</SelectItem>
            <SelectItem value="off">Aus</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      {unit === 'off' ? null : (
        <Field label="Betrag in Euro" htmlFor={FIELD.amount} required error={errors[FIELD.amount]}>
          <Input
            kind={AMOUNT_KIND}
            id={FIELD.amount}
            placeholder="100,00"
            value={amount}
            onChange={(event) => onAmountChange(event.target.value)}
          />
        </Field>
      )}
      <Field label="Gilt ab" htmlFor={FIELD.date} required error={errors[FIELD.date]}>
        <DatePicker
          id={FIELD.date}
          ariaLabel="Gilt ab"
          value={effectiveFrom}
          onChange={onEffectiveFromChange}
        />
      </Field>
    </CardContent>
  );
}

function StandbyAllowanceForm({
  settings,
  organizationId,
}: {
  settings: StandbyAllowanceSettings;
  organizationId: string;
}) {
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(saveStandbyAllowance);
  const [unit, setUnit] = useState<UnitChoice>(settings.today?.unit ?? 'week');
  const [amount, setAmount] = useState(centsToEuroInput(settings.today?.amountCents ?? null));
  const [effectiveFrom, setEffectiveFrom] = useSuggestedDate(settings.todayDate);
  const [errors, setErrors] = useState<FormErrors>({});

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isPending) return;
    const form = readForm(unit, amount, effectiveFrom);
    setErrors(form.errors);
    if (focusFirstInvalidField(form.errors) || !effectiveFrom) return;
    try {
      const result = await run({
        organizationId,
        amountCents: form.amountCents,
        unit: unit === 'off' ? null : unit,
        effectiveFrom: toLocalDateString(effectiveFrom),
        expectedRuleCount: settings.ruleCount,
      });
      if (!result.success) {
        showBanner({
          message: describeFailure(result.error, ERROR_MESSAGES, ERROR_MESSAGES.update_failed),
          variant: 'error',
        });
        return;
      }
      // The action's response renders the route with the new change in the history.
      showBanner({
        message: savedMessage(toLocalDateString(effectiveFrom), unit, form.amountCents),
        variant: 'success',
      });
    } catch {
      showBanner({ message: ERROR_MESSAGES.update_failed, variant: 'error' });
    }
  };

  return (
    <form onSubmit={handleSubmit} aria-label="Bereitschaftspauschale ändern" noValidate>
      <StandbyAllowanceFields
        unit={unit}
        onUnitChange={setUnit}
        amount={amount}
        onAmountChange={setAmount}
        effectiveFrom={effectiveFrom}
        onEffectiveFromChange={(date) => {
          setEffectiveFrom(date);
          if (date) setErrors((current) => ({ ...current, [FIELD.date]: undefined }));
        }}
        errors={errors}
      />
      <CardFooter className="flex flex-col items-start gap-3 border-t sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          Die Pauschale gilt ab dem Datum. Abgeschlossene Monate und frühere Lohnexporte bleiben, wie sie
          sind.
        </p>
        <span className="flex items-center gap-2">
          <InlinePending active={isPending} label="Bereitschaftspauschale wird gespeichert" />
          <Button type="submit" disabled={isPending}>
            {isPending ? 'Speichert…' : 'Pauschale speichern'}
          </Button>
        </span>
      </CardFooter>
    </form>
  );
}

/**
 * The Bereitschaftspauschale (docs/features/time-tracking.md,
 * „Bereitschaftspauschale“): the amount in force today, every change with who
 * made it and the amount before, and for the Admin the form for the next
 * change. Büro reads it.
 */
export function StandbyAllowanceCard({
  settings,
  organizationId,
  canEdit,
}: {
  settings: StandbyAllowanceSettings;
  /** The organization the page was rendered for; the save names it. */
  organizationId: string;
  canEdit: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Bereitschaftspauschale</CardTitle>
        <CardDescription>
          Ein fester Betrag für jede Bereitschaftswoche oder -schicht aus „Service → Bereitschaft“. Der
          Lohnexport eines abgeschlossenen Monats führt ihn je Person unter der Lohnart
          „Bereitschaftspauschale“ aus „Regeln & Export“. Eine Woche zählt im Monat ihres Donnerstags, für
          alle, die donnerstags um 12 Uhr Bereitschaft haben. Einsätze werden weiter nach Stunden bezahlt.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p>
          Heute: <span className="font-medium">{valueLabel(settings.today)}</span>
        </p>
        {settings.lines.length > 0 ? (
          <ul aria-label="Verlauf der Bereitschaftspauschale" className="divide-y">
            {settings.lines.map((line) => (
              <AllowanceHistoryLine key={line.id} line={line} />
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">Seit Beginn: Aus.</p>
        )}
      </CardContent>
      {canEdit ? (
        // A new history from another session starts a new draft, so its save compares the history it shows.
        <StandbyAllowanceForm key={settings.ruleCount} settings={settings} organizationId={organizationId} />
      ) : (
        <CardFooter className="border-t">
          <p className="text-sm text-muted-foreground">
            Du kannst die Pauschale einsehen, aber nur der Admin kann sie ändern.
          </p>
        </CardFooter>
      )}
    </Card>
  );
}
