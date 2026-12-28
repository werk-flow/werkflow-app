'use client';

import { ASSIGNMENT_DESCRIPTION, POLICY_DATE } from '@/components/zeiterfassung/time-account-settings-copy';
import { useState, type FormEvent } from 'react';
import { AreaActionRow, AreaReadGroup, AreaRowActions } from '@/components/shared/area-form';
import { Section } from '@/components/shared/section';
import { ADJUSTMENT_KIND_LABELS } from '@/components/zeiterfassung/time-account-settings-forms';
import { TimeAccountSubmitButton } from '@/components/zeiterfassung/time-account-submit-button';
import { getTimeAccountFailureMessage } from '@/lib/time-accounts/messages';
import { formatMinutes } from '@/lib/time-accounts/presentation';
import { formatGermanDate } from '@/lib/utils';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { TimeAccountDateField } from '@/components/zeiterfassung/time-account-date-field';
import { useTimeAccountForm } from '@/components/zeiterfassung/use-time-account-form';
import { assignEmployeeTimePolicy } from '@/lib/time-accounts/actions';
import {
  decideTimeAccountAdjustment,
  withdrawTimeAccountAdjustment,
} from '@/lib/time-accounts/decision-actions';
import type { TimeAccountSettingsData } from '@/lib/time-accounts/queries';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

type SettingsEmployee = TimeAccountSettingsData['employees'][number];

type Policy = TimeAccountSettingsData['policies'][number];

const dateId = 'policy-assignment-date';
const reasonId = 'policy-assignment-reason';
function assignmentErrors(data: FormData) {
  return {
    [dateId]: data.get('validFrom') ? undefined : 'Bitte wähle ein gültiges Datum.',
    [reasonId]: String(data.get('reason') ?? '').trim() ? undefined : 'Gib einen Grund an.',
  };
}
function ruleChoices([first, ...others]: [Policy, ...Policy[]], employee: SettingsEmployee) {
  const choice = (policy: Policy) => ({
    value: policy.id,
    label: policy.name + ' · V' + policy.version,
    selected: employee.assignedPolicyId === policy.id,
  });
  return [choice(first), ...others.map(choice)] as const;
}

function EmployeeRuleDialog({
  employee,
  policies,
  today,
  open,
  onOpenChange,
}: {
  employee: SettingsEmployee;
  policies: [Policy, ...Policy[]];
  today: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { handleSubmit, clearError, isPending, pendingValue, error } = useTimeAccountForm({
    action: 'assignPolicy',
    serverAction: assignEmployeeTimePolicy,
    fallback: 'assignment_failed',
    successMessage: () => 'Die Regel ist zugewiesen.',
  });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Regel ändern"
      description={`${employee.employeeName} · Ein Klick auf eine Regel weist sie zu.`}
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          error,
          onSubmit: async (event) => {
            const next = assignmentErrors(new FormData(event.currentTarget));
            setErrors(next);
            if (focusFirstInvalidField(next)) return clearError();
            if (await handleSubmit(event)) onOpenChange(false);
          },
          submit: {
            label: `Regel für ${employee.employeeName}`,
            name: 'policyId',
            choices: ruleChoices(policies, employee),
            pending: isPending,
            pendingValue,
          },
          sections: [
            {
              fields: (
                <>
                  <input type="hidden" name="employeeRecordId" value={employee.employeeRecordId} />
                  <Field density="form" label={POLICY_DATE} htmlFor={dateId} required error={errors[dateId]}>
                    <TimeAccountDateField
                      id={dateId}
                      name="validFrom"
                      initialValue={today}
                      ariaLabel={`Regel gültig ab für ${employee.employeeName}`}
                      onPick={() => setErrors((previous) => ({ ...previous, [dateId]: undefined }))}
                    />
                  </Field>
                  <Field density="form" label="Grund" htmlFor={reasonId} required error={errors[reasonId]}>
                    <Input
                      name="reason"
                      defaultValue="Individuelle Arbeitszeitregel"
                      aria-label={`Grund der Regel für ${employee.employeeName}`}
                      onChange={() => setErrors((previous) => ({ ...previous, [reasonId]: undefined }))}
                    />
                  </Field>
                </>
              ),
            },
          ],
        },
      }}
    />
  );
}

export function EmployeeTimePolicyAssignments({
  settings,
  today,
}: {
  settings: TimeAccountSettingsData;
  today: string;
}) {
  const [draft, setDraft] = useState<{ id: number; person: string } | null>(null);
  const [open, setOpen] = useState(false);
  const employee = settings.employees.find((row) => row.employeeRecordId === draft?.person);
  const [first, ...others] = settings.policies.filter((policy) => !policy.isDefault);
  const standard = settings.policies.find((policy) => policy.isDefault);
  return (
    <AreaReadGroup title="Individuelle Regeln" description={ASSIGNMENT_DESCRIPTION}>
      {!first || settings.policies.length < 2 ? (
        <p className="text-sm text-muted-foreground">
          Lege zuerst einen weiteren Regelsatz an, um eine individuelle Ausnahme zuzuweisen.
        </p>
      ) : settings.employees.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Lege zuerst Mitarbeitende an, um eine individuelle Ausnahme zuzuweisen.
        </p>
      ) : (
        <>
          <div className="divide-y">
            {settings.employees.map((row) => {
              const rule = row.assignedPolicyId
                ? settings.policies.find((policy) => policy.id === row.assignedPolicyId)
                : standard;
              return (
                <AreaActionRow
                  key={row.employeeRecordId}
                  title={row.employeeName}
                  detail={rule?.name ?? '—'}
                  action={
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Regel ändern für ${row.employeeName}`}
                      onClick={() => {
                        setDraft((previous) => ({
                          id: (previous?.id ?? 0) + 1,
                          person: row.employeeRecordId,
                        }));
                        setOpen(true);
                      }}
                    >
                      Regel ändern
                    </Button>
                  }
                />
              );
            })}
          </div>
          {draft && employee && (
            <EmployeeRuleDialog
              key={draft.id}
              employee={employee}
              policies={[first, ...others]}
              today={today}
              open={open}
              onOpenChange={setOpen}
            />
          )}
        </>
      )}
    </AreaReadGroup>
  );
}

const AWAITING_OTHER_PERSON = 'Wartet auf die Freigabe durch eine andere Person.';

type PendingAdjustment = TimeAccountSettingsData['pendingAdjustments'][number];

/** The proposer's own open request: another person decides it, the proposer may withdraw it. */
function OwnPendingTimeAccountAdjustment({ request }: { request: PendingAdjustment }) {
  const { handleSubmit, isPending, pendingValue, error } = useTimeAccountForm({
    action: 'withdrawAdjustment',
    serverAction: withdrawTimeAccountAdjustment,
    fallback: 'withdraw_failed',
    successMessage: () => 'Der Antrag ist zurückgezogen.',
  });
  return (
    <form onSubmit={handleSubmit} aria-label={`Eigener Antrag für ${request.employeeName}`}>
      <input type="hidden" name="requestId" value={request.id} />
      <input type="hidden" name="expectedVersion" value={request.version} />
      <AreaRowActions note={AWAITING_OTHER_PERSON} error={error}>
        <TimeAccountSubmitButton
          variant="outline"
          size="sm"
          isPending={isPending}
          pendingValue={pendingValue}
          pendingLabel="Antrag wird zurückgezogen"
        >
          Zurückziehen
        </TimeAccountSubmitButton>
      </AreaRowActions>
    </form>
  );
}

function PendingDecisionForm({ request }: { request: PendingAdjustment }) {
  const { handleSubmit, handleKeyDown, isPending, pendingValue, error, clearError } = useTimeAccountForm({
    action: 'decideAdjustment',
    serverAction: decideTimeAccountAdjustment,
    fallback: 'decision_failed',
    successMessage: (formData) =>
      formData.get('decision') === 'approved' ? 'Der Antrag ist freigegeben.' : 'Der Antrag ist abgelehnt.',
  });
  const [reasonMissing, setReasonMissing] = useState(false);
  const reasonId = `adjustment-decision-${request.id}`;
  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    const missing = new FormData(event.currentTarget).get('reason') === '';
    setReasonMissing(missing);
    if (focusFirstInvalidField({ [reasonId]: missing ? 'missing' : undefined })) {
      event.preventDefault();
      clearError();
      return;
    }
    await handleSubmit(event);
  };
  return (
    <form onSubmit={submit} noValidate aria-label={`Entscheidung für ${request.employeeName}`}>
      <input type="hidden" name="requestId" value={request.id} />
      <input type="hidden" name="expectedVersion" value={request.version} />
      <AreaRowActions
        error={error}
        field={
          <Field
            density="form"
            label={`Entscheidungsgrund für ${request.employeeName}`}
            htmlFor={reasonId}
            hideLabel
            required
            error={reasonMissing ? getTimeAccountFailureMessage('decideAdjustment', 'reason_required') : null}
          >
            <Input
              name="reason"
              placeholder="Entscheidungsgrund"
              onKeyDown={handleKeyDown}
              onChange={() => setReasonMissing(false)}
            />
          </Field>
        }
      >
        <TimeAccountSubmitButton
          name="decision"
          value="rejected"
          variant="outline"
          size="sm"
          isPending={isPending}
          pendingValue={pendingValue}
          pendingLabel="Antrag wird abgelehnt"
        >
          Ablehnen
        </TimeAccountSubmitButton>
        <TimeAccountSubmitButton
          name="decision"
          value="approved"
          variant="outline"
          size="sm"
          isPending={isPending}
          pendingValue={pendingValue}
          pendingLabel="Antrag wird freigegeben"
        >
          Freigeben
        </TimeAccountSubmitButton>
      </AreaRowActions>
    </form>
  );
}

function PendingTimeAccountAdjustment({
  request,
  canApprove,
}: {
  request: PendingAdjustment;
  /** The reader asked the approval scope and whether the caller proposed it. */
  canApprove: boolean;
}) {
  return (
    <AreaActionRow
      stacked="start"
      title={`${request.employeeName} · ${formatMinutes(request.minutes)}`}
      detail={`${ADJUSTMENT_KIND_LABELS[request.kind]} · ${formatGermanDate(request.effectiveDate)} · ${request.reason}`}
      action={
        canApprove ? (
          <PendingDecisionForm request={request} />
        ) : request.ownProposal ? (
          <OwnPendingTimeAccountAdjustment request={request} />
        ) : (
          <p className="text-action text-muted-foreground">{AWAITING_OTHER_PERSON}</p>
        )
      }
    />
  );
}

/** The open requests: the proposer withdraws, another person in scope decides. */
export function PendingTimeAccountAdjustments({
  pendingAdjustments,
}: {
  pendingAdjustments: TimeAccountSettingsData['pendingAdjustments'];
}) {
  return (
    <Section
      density="form"
      title="Offene Freigaben"
      count={pendingAdjustments.length}
      state={{
        kind: 'ready',
        content: (
          <div className="divide-y">
            {pendingAdjustments.map((request) => (
              <PendingTimeAccountAdjustment
                key={request.id}
                request={request}
                canApprove={request.canApprove}
              />
            ))}
          </div>
        ),
      }}
    />
  );
}
