'use client';

import { useState, type FormEvent } from 'react';

import { FormPair } from '@/components/shared/form-body';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { AreaFormGroup } from '@/components/shared/area-form';
import { DatePicker } from '@/components/ui/date-picker';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
import { Input } from '@/components/ui/input';
import { ListRow } from '@/components/ui/list-row';
import { useSuggestedDate } from '@/components/zeiterfassung/time-account-date-field';
import { TimeAccountList } from '@/components/zeiterfassung/time-account-list';
import { TimeAccountSubmitButton } from '@/components/zeiterfassung/time-account-submit-button';
import { useServerAction } from '@/hooks/use-server-action';
import { openTimeAccounts } from '@/lib/time-accounts/actions';
import {
  BALANCE_INPUT_ERROR,
  parseSignedHoursMinutes,
  ZERO_BALANCE_INPUT,
} from '@/lib/time-accounts/balance-input';
import { getTimeAccountFailureMessage } from '@/lib/time-accounts/messages';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { earliestOpeningDate, OPENING_DATE_TOO_OLD, startDateHint } from '@/lib/time-accounts/opening-dates';
import type { TimeAccountSettingsData } from '@/lib/time-accounts/queries';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { formatGermanDate, toLocalDateString } from '@/lib/utils';

type MissingAccount = TimeAccountSettingsData['missingAccounts'][number];

const OPEN_ALL = 'all';
const OPENED_ON_ID = 'open-accounts-opened-on';
const REASON_ID = 'open-accounts-reason';
// Each person's balance and „Eröffnen“ are one native form, so Enter in a
// balance opens that person's account only. The shared date and reason sit
// outside every form, and „Alle eröffnen“ is a plain button: no key ever
// opens every account while other balances may still read 0:00.

const balanceInputId = (employeeRecordId: string): string => `opening-balance-${employeeRecordId}`;

/** Why a period covers this person or not: the recorded entry and exit dates. */
function employmentHint(employee: MissingAccount): string | null {
  const parts = [
    employee.entryDate ? `Eintritt ${formatGermanDate(employee.entryDate)}` : null,
    employee.exitDate ? `Austritt ${formatGermanDate(employee.exitDate)}` : null,
  ].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** As wide as the field and its button: the sentence wraps there instead of moving them. */
const ERROR_WIDTH = { width: 0, minWidth: '100%' };

function MissingAccountRow({
  employee,
  balance,
  invalid,
  error,
  onBalanceChange,
  onSubmit,
  isPending,
  pendingValue,
}: {
  employee: MissingAccount;
  balance: string;
  invalid: boolean;
  /** Why the server refused to open this person's account. */
  error: string | null;
  onBalanceChange: (balance: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  isPending: boolean;
  pendingValue: string | null;
}) {
  const hint = employmentHint(employee);
  const inputId = balanceInputId(employee.employeeRecordId);
  const errorId = `${inputId}-problem`;
  return (
    <ListRow variant="result">
      <form
        onSubmit={onSubmit}
        noValidate
        className="flex flex-col gap-x-4 gap-y-2 md:flex-row md:justify-between"
      >
        <p className="min-w-0 text-sm font-semibold wrap-anywhere">
          {employee.employeeName}
          {hint && <span className="block text-xs font-normal text-muted-foreground">{hint}</span>}
        </p>
        <div className="md:shrink-0">
          <div className="flex items-end gap-2">
            <Field
              density="form"
              label="Anfangssaldo (Std:Min)"
              htmlFor={inputId}
              required
              className="w-36 whitespace-nowrap"
            >
              <Input
                value={balance}
                onChange={(event) => onBalanceChange(event.target.value)}
                autoComplete="off"
                className="w-36 tabular-nums"
                aria-label={`Anfangssaldo für ${employee.employeeName}`}
                aria-invalid={invalid || undefined}
                aria-describedby={invalid ? errorId : undefined}
              />
            </Field>
            {/* One button per person stays quiet, so orange keeps marking „Alle eröffnen“. */}
            <div className="flex h-11 items-center md:h-9">
              <TimeAccountSubmitButton
                value={employee.employeeRecordId}
                variant="outline"
                size="sm"
                isPending={isPending}
                pendingValue={pendingValue}
                pendingLabel="Zeitkonto wird eröffnet"
                aria-label={`Zeitkonto für ${employee.employeeName} eröffnen`}
              >
                Eröffnen
              </TimeAccountSubmitButton>
            </div>
          </div>
          <div style={ERROR_WIDTH}>
            <ErrorText id={errorId} field>
              {invalid ? BALANCE_INPUT_ERROR : null}
            </ErrorText>
          </div>
        </div>
      </form>
      <ErrorText className="mt-2">{error}</ErrorText>
    </ListRow>
  );
}

// A field without an error holds undefined, so typing clears it.
type OpeningErrors = {
  openedOn?: string | undefined;
  reason?: string | undefined;
  balances: readonly string[];
};

/** Why the shared opening date cannot be sent: missing, or older than the bound. */
function openedOnError(openedOn: Date | undefined, today: string): string | undefined {
  if (!openedOn) return 'Wähle das Eröffnungsdatum.';
  return toLocalDateString(openedOn) < earliestOpeningDate(today) ? OPENING_DATE_TOO_OLD : undefined;
}

/** What the submission lacks, and the controls to mark, in the order of the form. */
function checkOpening(input: {
  today: string;
  openedOn: Date | undefined;
  reason: string;
  people: readonly MissingAccount[];
  balanceOf: (employeeRecordId: string) => string;
}): { errors: OpeningErrors; invalidControlIds: string[] } {
  const errors: OpeningErrors = {
    openedOn: openedOnError(input.openedOn, input.today),
    ...(input.reason.trim() ? {} : { reason: 'Gib einen Grund für die Eröffnung an.' }),
    balances: input.people
      .map((employee) => employee.employeeRecordId)
      .filter((id) => parseSignedHoursMinutes(input.balanceOf(id)) === null),
  };
  return {
    errors,
    invalidControlIds: [
      ...(errors.openedOn ? [OPENED_ON_ID] : []),
      ...(errors.reason ? [REASON_ID] : []),
      ...errors.balances.map(balanceInputId),
    ],
  };
}

type OpeningFormProps = {
  missingAccounts: readonly MissingAccount[];
  suggestedStartDate: string;
  /** The refusal of the last try, held by the card. */
  error: string | null;
  onError: (error: string | null) => void;
};

/**
 * The state and submission of the opening form: the clicked button names one
 * person or everyone listed, a missing input marks its fields and sends
 * nothing, and a refusal stays at the form.
 */
function useOpenTimeAccounts({ missingAccounts, suggestedStartDate, onError: setError }: OpeningFormProps) {
  const { showBanner } = useBanner();
  const [openedOn, pickOpenedOn] = useSuggestedDate(suggestedStartDate);
  const [reason, setReason] = useState('Einführung des Zeitkontos');
  const [balances, setBalances] = useState<Readonly<Record<string, string>>>({});
  const [errors, setErrors] = useState<OpeningErrors>({ balances: [] });
  const [pendingValue, setPendingValue] = useState<string | null>(null);
  const { run, isPending } = useServerAction(openTimeAccounts);
  const balanceOf = (employeeRecordId: string): string => balances[employeeRecordId] ?? ZERO_BALANCE_INPUT;

  // A change to an input removes its mark and the refusal of the last try.
  const clearErrors = (clear: (previous: OpeningErrors) => OpeningErrors): void => {
    setError(null);
    setErrors(clear);
  };
  const changeOpenedOn = (date: Date | undefined): void => {
    pickOpenedOn(date);
    clearErrors((previous) => ({ ...previous, openedOn: undefined }));
  };
  const changeReason = (text: string): void => {
    setReason(text);
    clearErrors((previous) => ({ ...previous, reason: undefined }));
  };
  const changeBalance = (id: string, balance: string): void => {
    setBalances((previous) => ({ ...previous, [id]: balance }));
    clearErrors((previous) => ({ ...previous, balances: previous.balances.filter((other) => other !== id) }));
  };

  /** Opens one person's account, or every listed one for `OPEN_ALL`. */
  const submit = async (target: string): Promise<void> => {
    setError(null);
    const people =
      target === OPEN_ALL
        ? missingAccounts
        : missingAccounts.filter((employee) => employee.employeeRecordId === target);
    const check = checkOpening({ today: getBusinessTodayIso(), openedOn, reason, people, balanceOf });
    setErrors(check.errors);
    if (!openedOn || check.invalidControlIds.length > 0) {
      focusFirstInvalidField(Object.fromEntries(check.invalidControlIds.map((id) => [id, 'invalid'])));
      return;
    }
    setPendingValue(target);
    try {
      const result = await run({
        openedOn: toLocalDateString(openedOn),
        reason,
        openings: people.map((employee) => ({
          employeeRecordId: employee.employeeRecordId,
          openingBalance: balanceOf(employee.employeeRecordId),
        })),
      });
      if (!result.success) {
        setError(getTimeAccountFailureMessage('openAccount', result.error));
        return;
      }
      showBanner({
        variant: 'success',
        message:
          people.length === 1 ? 'Das Zeitkonto ist eröffnet.' : `${people.length} Zeitkonten sind eröffnet.`,
      });
    } catch {
      setError(getTimeAccountFailureMessage('openAccount', 'open_failed'));
    }
  };

  const submitPerson =
    (employeeRecordId: string) =>
    async (event: FormEvent<HTMLFormElement>): Promise<void> => {
      event.preventDefault();
      await submit(employeeRecordId);
    };

  return {
    shared: { openedOn, changeOpenedOn, reason, changeReason },
    balanceOf,
    changeBalance,
    errors,
    isPending,
    pendingValue,
    submitPerson,
    submitAll: () => submit(OPEN_ALL),
  };
}

/**
 * Opens missing accounts with one shared date and reason and each person's
 * balance as „±HH:MM“: one person from their row, or everyone listed
 * through „Alle eröffnen“, all or none.
 */
function OpenTimeAccountsForm(props: OpeningFormProps) {
  const { missingAccounts, suggestedStartDate, error } = props;
  const { shared, balanceOf, changeBalance, errors, isPending, pendingValue, submitPerson, submitAll } =
    useOpenTimeAccounts(props);
  const openingAll = isPending && pendingValue === OPEN_ALL;
  // Another session may open the person's account meanwhile: their row is gone, the refusal still shows.
  const refusedInRow = missingAccounts.some(({ employeeRecordId }) => employeeRecordId === pendingValue);
  return (
    <section aria-label="Zeitkonten eröffnen">
      <FormPair>
        <Field
          density="form"
          label="Eröffnungsdatum"
          htmlFor={OPENED_ON_ID}
          required
          description={startDateHint(suggestedStartDate)}
          error={errors.openedOn}
        >
          <DatePicker value={shared.openedOn} onChange={shared.changeOpenedOn} />
        </Field>
        <Field density="form" label="Grund" htmlFor={REASON_ID} required error={errors.reason}>
          <Input value={shared.reason} onChange={(event) => shared.changeReason(event.target.value)} />
        </Field>
      </FormPair>
      <div className="mt-4 divide-y border-y">
        {missingAccounts.map((employee) => (
          <MissingAccountRow
            key={employee.employeeRecordId}
            employee={employee}
            balance={balanceOf(employee.employeeRecordId)}
            invalid={errors.balances.includes(employee.employeeRecordId)}
            error={pendingValue === employee.employeeRecordId ? error : null}
            onBalanceChange={(balance) => changeBalance(employee.employeeRecordId, balance)}
            onSubmit={submitPerson(employee.employeeRecordId)}
            isPending={isPending}
            pendingValue={pendingValue}
          />
        ))}
      </div>
      <ErrorText className="mt-4">{refusedInRow ? null : error}</ErrorText>
      <div className="mt-4 flex justify-end">
        <Button
          type="button"
          size="form-submit"
          onClick={submitAll}
          disabled={isPending}
          aria-busy={openingAll || undefined}
        >
          <InlinePending active={openingAll} label="Zeitkonten werden eröffnet" />
          Alle eröffnen
        </Button>
      </div>
    </section>
  );
}

/** Opens the missing accounts, then lists the opened ones with their corrections. */
export function MissingTimeAccountsCard({
  settings,
  today,
}: {
  settings: Pick<
    TimeAccountSettingsData,
    'openAccountCount' | 'employeeCount' | 'missingAccounts' | 'accounts' | 'suggestedStartDate'
  >;
  today: string;
}) {
  // Kept here: the form goes when another session opens the last account, the refusal of this one stays.
  const [error, setError] = useState<string | null>(null);
  return (
    <AreaFormGroup
      title="Zeitkonten"
      description={
        <>
          {settings.openAccountCount} von {settings.employeeCount} Zeitkonten sind eröffnet. Ein Monat umfasst
          jede Person, die in ihm beschäftigt ist: Eintritt spätestens an seinem letzten Tag, Austritt
          frühestens an seinem ersten. Jeder Anfangssaldo wird mit Datum und Grund ausdrücklich bestätigt.
        </>
      }
      state={{
        kind: 'read',
        content: (
          <div className="space-y-5">
            {settings.missingAccounts.length === 0 ? (
              <div>
                <p className="text-sm text-muted-foreground">Alle Zeitkonten sind eröffnet.</p>
                <ErrorText className="mt-2">{error}</ErrorText>
              </div>
            ) : (
              <OpenTimeAccountsForm
                missingAccounts={settings.missingAccounts}
                suggestedStartDate={settings.suggestedStartDate}
                error={error}
                onError={setError}
              />
            )}
            <TimeAccountList
              accounts={settings.accounts}
              today={today}
              suggestedStartDate={settings.suggestedStartDate}
              isAdmin
            />
          </div>
        ),
      }}
    />
  );
}
