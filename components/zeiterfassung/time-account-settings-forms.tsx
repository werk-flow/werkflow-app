'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { AreaFormGroup } from '@/components/shared/area-form';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-body';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { TimeAccountDateField } from '@/components/zeiterfassung/time-account-date-field';
import { getTimeAccountFailureMessage } from '@/lib/time-accounts/messages';
import { useTimeAccountForm } from '@/components/zeiterfassung/use-time-account-form';
import { createStarterTimePolicy, submitTimeAccountAdjustment } from '@/lib/time-accounts/actions';
import { adjustmentHoursError } from '@/lib/time-accounts/balance-input';
import { startDateHint } from '@/lib/time-accounts/opening-dates';
import { formatMinutes } from '@/lib/time-accounts/presentation';
import type { TimeAccountSettingsData } from '@/lib/time-accounts/queries';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

/** Confirms the default policy version or creates an exception policy, from the proposed start date on. */
export function StarterTimePolicyForm({ startDate, children }: { startDate: string; children: ReactNode }) {
  const { handleSubmit, clearError, isPending, pendingValue, error } = useTimeAccountForm({
    action: 'createPolicy',
    serverAction: createStarterTimePolicy,
    fallback: 'policy_save_failed',
    successMessage: (formData) =>
      formData.get('policyKind') === 'exception'
        ? 'Die Ausnahmeregel ist angelegt.'
        : 'Die Standardversion ist gespeichert.',
  });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const nameId = 'time-policy-name';
  const dateId = 'time-policy-effective-from';
  const edit = (id: string) => setErrors((previous) => ({ ...previous, [id]: undefined }));
  return (
    <AreaFormGroup
      title="Arbeitszeitregel"
      description="Der Startsatz nutzt die sechs Aktivitätsarten und 0, 50 oder 100 Prozent. Weitere Sätze und Prozentwerte können später ergänzt werden. Jeder Tag gilt nach der Version mit dem spätesten Beginn bis zu diesem Tag."
      state={{
        kind: 'ready',
        error,
        onSubmit: async (event) => {
          const data = new FormData(event.currentTarget);
          const next = {
            [nameId]: String(data.get('name') ?? '').trim()
              ? undefined
              : getTimeAccountFailureMessage('createPolicy', 'invalid_policy_name'),
            [dateId]: data.get('effectiveFrom') ? undefined : 'Bitte wähle ein gültiges Datum.',
          };
          setErrors(next);
          if (focusFirstInvalidField(next)) return clearError();
          await handleSubmit(event);
        },
        submit: {
          label: 'Zeitregel anlegen',
          name: 'policyKind',
          pending: isPending,
          pendingValue,
          choices: [
            { label: 'Standardversion bestätigen', value: 'default' },
            { label: 'Neue Ausnahmeregel anlegen', value: 'exception' },
          ],
        },
        sections: [
          {
            fields: (
              <>
                {children}
                <FormPair>
                  <Field density="form" label="Name" htmlFor={nameId} required error={errors[nameId]}>
                    <Input name="name" defaultValue="Standard-Arbeitszeit" onChange={() => edit(nameId)} />
                  </Field>
                  <Field
                    density="form"
                    label="Gültig ab"
                    htmlFor={dateId}
                    required
                    description={startDateHint(startDate)}
                    error={errors[dateId]}
                  >
                    <TimeAccountDateField
                      id={dateId}
                      name="effectiveFrom"
                      initialValue={startDate}
                      ariaLabel="Gültig ab"
                      onPick={() => edit(dateId)}
                    />
                  </Field>
                </FormPair>
              </>
            ),
          },
        ],
      }}
    />
  );
}

type Account = TimeAccountSettingsData['accounts'][number];

/** The kinds a balance changes by, as the dialog offers them and an open request names its own. */
export const ADJUSTMENT_KIND_LABELS = {
  manual_adjustment: 'Korrektur',
  expiry: 'Verfall',
  payout: 'Auszahlung',
} as const satisfies Record<TimeAccountSettingsData['pendingAdjustments'][number]['kind'], string>;

type AdjustmentKey = 'hours' | 'date' | 'reason';

type AdjustmentErrors = Record<AdjustmentKey, string | null>;

const NO_ADJUSTMENT_ERRORS: AdjustmentErrors = { hours: null, date: null, reason: null };

/** What a submitted adjustment lacks, in the order of the form. */
function checkAdjustment(data: FormData): AdjustmentErrors {
  return {
    hours: adjustmentHoursError(String(data.get('hours') ?? '')),
    date: data.get('effectiveDate') ? null : 'Wähle das Datum, ab dem die Korrektur gilt.',
    reason: String(data.get('reason') ?? '').trim() ? null : 'Gib einen Grund für die Korrektur an.',
  };
}

/**
 * The fields of one adjustment. The hours take „±HH:MM“ like the opening
 * balance. On submit, wrong or zero hours, a missing date and a missing
 * reason mark their fields, focus the first and send nothing; editing a field
 * clears its mark.
 */
function useAdjustmentFields({
  account,
  today,
  handleSubmit,
}: {
  account: Account;
  today: string;
  handleSubmit: (event: FormEvent<HTMLFormElement>) => Promise<boolean>;
}) {
  const formId = `adjustment-${account.id}`;
  const ids = { hours: `${formId}-hours`, date: `${formId}-date`, reason: `${formId}-reason` };
  const [errors, setErrors] = useState<AdjustmentErrors>(NO_ADJUSTMENT_ERRORS);
  // The account version a draft was started against, by its first edit of any
  // field: a live refresh that changes the balance must not carry the draft
  // over to it, so its save is refused as stale, again on every retry. An
  // accepted save or closing the dialog ends the draft.
  const [draftVersion, setDraftVersion] = useState<number | null>(null);
  const edit = (key: AdjustmentKey): void => {
    setErrors((previous) => ({ ...previous, [key]: null }));
    setDraftVersion((previous) => previous ?? account.version);
  };
  /** Resolves true only when the server accepted the adjustment. */
  const submitChecked = async (event: FormEvent<HTMLFormElement>): Promise<boolean> => {
    const next = checkAdjustment(new FormData(event.currentTarget));
    setErrors(next);
    const invalid = focusFirstInvalidField({
      [ids.hours]: next.hours ?? undefined,
      [ids.date]: next.date ?? undefined,
      [ids.reason]: next.reason ?? undefined,
    });
    return invalid ? false : handleSubmit(event);
  };
  const field = (key: AdjustmentKey, label: string, control: ReactNode) => (
    <Field density="form" label={label} htmlFor={ids[key]} required error={errors[key]}>
      {control}
    </Field>
  );
  const fields = (
    <>
      <input type="hidden" name="accountId" value={account.id} />
      <input type="hidden" name="expectedVersion" value={draftVersion ?? account.version} />
      <FormPair>
        {field(
          'hours',
          'Stunden (Std:Min)',
          <Input
            name="hours"
            type="text"
            autoComplete="off"
            placeholder="+0:00"
            aria-label={`Stunden der Korrektur für ${account.employeeName}`}
            onChange={() => edit('hours')}
          />,
        )}
        {field(
          'date',
          'Wirksam am',
          <TimeAccountDateField
            name="effectiveDate"
            id={ids.date}
            initialValue={today}
            ariaLabel={`Wirksamkeitsdatum für ${account.employeeName}`}
            onPick={() => edit('date')}
          />,
        )}
      </FormPair>
      {field(
        'reason',
        'Grund',
        <Input
          name="reason"
          type="text"
          autoComplete="off"
          aria-label={`Korrekturgrund für ${account.employeeName}`}
          onChange={() => edit('reason')}
        />,
      )}
    </>
  );
  return { fields, submitChecked };
}

/** Requests a correction, expiry or payout of one account: the pressed kind sends the request. */
export function TimeAccountAdjustmentDialog({
  account,
  today,
  isAdmin,
  open,
  onOpenChange,
}: {
  account: Account;
  today: string;
  isAdmin: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { handleSubmit, isPending, pendingValue, error } = useTimeAccountForm({
    action: 'submitAdjustment',
    serverAction: submitTimeAccountAdjustment,
    fallback: 'adjustment_failed',
    successMessage: () => 'Der Antrag ist gespeichert. Er wird nach der Freigabe in den Saldo übernommen.',
  });
  const { fields, submitChecked } = useAdjustmentFields({ account, today, handleSubmit });
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Zeitkonto korrigieren"
      description={`${account.employeeName} · Saldo ${formatMinutes(account.currentBalanceMinutes)}`}
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: async (event) => {
            if (await submitChecked(event)) onOpenChange(false);
          },
          submit: {
            label: `Art der Korrektur für ${account.employeeName}`,
            name: 'adjustmentKind',
            choices: [
              { value: 'manual_adjustment', label: ADJUSTMENT_KIND_LABELS.manual_adjustment },
              { value: 'expiry', label: ADJUSTMENT_KIND_LABELS.expiry },
              { value: 'payout', label: ADJUSTMENT_KIND_LABELS.payout },
            ],
            pending: isPending,
            pendingValue,
          },
          error,
          sections: [
            {
              fields: (
                <>
                  {fields}
                  <p className="text-action text-muted-foreground">
                    {isAdmin
                      ? 'Korrekturen, Verfall und Auszahlung werden beantragt und erst nach einer getrennten Freigabe in den Saldo übernommen.'
                      : 'Büro-Nutzer können Korrekturen, Verfall und Auszahlung beantragen. Eine getrennte Freigabe ist erforderlich.'}
                  </p>
                </>
              ),
            },
          ],
        },
      }}
    />
  );
}
