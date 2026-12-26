'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { Section } from '@/components/shared/section';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ListRow } from '@/components/ui/list-row';
import { TimeAccountDateField } from '@/components/zeiterfassung/time-account-date-field';
import {
  PersonRow,
  PersonTable,
  type PersonLayout,
} from '@/components/zeiterfassung/time-account-person-table';
import { ADJUSTMENT_KIND_LABELS } from '@/components/zeiterfassung/time-account-settings-forms';
import { TimeAccountSubmitButton } from '@/components/zeiterfassung/time-account-submit-button';
import { useTimeAccountForm } from '@/components/zeiterfassung/use-time-account-form';
import { assignEmployeeTimePolicy } from '@/lib/time-accounts/actions';
import {
  decideTimeAccountAdjustment,
  withdrawTimeAccountAdjustment,
} from '@/lib/time-accounts/decision-actions';
import { getTimeAccountFailureMessage } from '@/lib/time-accounts/messages';
import type { TimeAccountSettingsData } from '@/lib/time-accounts/queries';
import { formatMinutes } from '@/lib/time-accounts/presentation';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { formatGermanDate } from '@/lib/utils';

type SettingsEmployee = TimeAccountSettingsData['employees'][number];
type PersonCells = Parameters<typeof PersonRow>[0]['cells'];

/** The non-default policies: a click on one assigns it. */
function PolicyChoiceButtons({
  formId,
  employee,
  policies,
  isPending,
  pendingValue,
}: {
  formId: string;
  employee: SettingsEmployee;
  policies: TimeAccountSettingsData['policies'];
  isPending: boolean;
  pendingValue: string | null;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={`Regel für ${employee.employeeName}`}>
      {policies
        .filter((policy) => !policy.isDefault)
        .map((policy) => (
          <TimeAccountSubmitButton
            key={policy.id}
            form={formId}
            name="policyId"
            value={policy.id}
            variant={employee.assignedPolicyId === policy.id ? 'selected' : 'outline'}
            size="sm"
            isPending={isPending}
            pendingValue={pendingValue}
            pendingLabel="Regel wird zugewiesen"
          >
            {policy.name} · V{policy.version}
          </TimeAccountSubmitButton>
        ))}
    </div>
  );
}

/**
 * The table row takes the bare controls; a card labels each one and puts the rules last. The row's date
 * keeps a hidden label, because its field shows why a date is refused.
 */
function policyAssignmentCells(
  layout: PersonLayout,
  { choices, validFrom, reason }: { choices: ReactNode; validFrom: ReactNode; reason: ReactNode },
): PersonCells {
  return layout === 'row'
    ? [
        { key: 'policy', content: choices },
        {
          key: 'validFrom',
          content: (
            <Field label="Gültig ab" required hideLabel>
              {validFrom}
            </Field>
          ),
        },
        { key: 'reason', content: reason },
      ]
    : [
        {
          key: 'validFrom',
          content: (
            <Field label="Gültig ab" required>
              {validFrom}
            </Field>
          ),
        },
        {
          key: 'reason',
          content: (
            <Field label="Grund" required>
              {reason}
            </Field>
          ),
        },
        { key: 'policy', content: choices },
      ];
}

function EmployeeTimePolicyAssignment({
  employee,
  policies,
  today,
  layout,
}: {
  employee: SettingsEmployee;
  policies: TimeAccountSettingsData['policies'];
  today: string;
  layout: PersonLayout;
}) {
  const { handleSubmit, handleKeyDown, isPending, pendingValue, error } = useTimeAccountForm({
    action: 'assignPolicy',
    serverAction: assignEmployeeTimePolicy,
    fallback: 'assignment_failed',
    successMessage: () => 'Die Regel ist zugewiesen.',
  });
  const formId = `policy-assignment-${layout}-${employee.employeeRecordId}`;
  const choices = (
    <PolicyChoiceButtons
      formId={formId}
      employee={employee}
      policies={policies}
      isPending={isPending}
      pendingValue={pendingValue}
    />
  );
  const validFrom = (
    <TimeAccountDateField
      form={formId}
      name="validFrom"
      initialValue={today}
      ariaLabel={`Regel gültig ab für ${employee.employeeName}`}
    />
  );
  // Enter in the text field must not submit through the first rule button.
  const reason = (
    <Input
      form={formId}
      name="reason"
      defaultValue="Individuelle Arbeitszeitregel"
      aria-label={`Grund der Regel für ${employee.employeeName}`}
      onKeyDown={handleKeyDown}
      required
    />
  );
  return (
    <PersonRow
      layout={layout}
      name={employee.employeeName}
      form={
        <form id={formId} onSubmit={handleSubmit} className="contents">
          <input type="hidden" name="employeeRecordId" value={employee.employeeRecordId} />
        </form>
      }
      cells={policyAssignmentCells(layout, { choices, validFrom, reason })}
      error={error}
    />
  );
}

export function EmployeeTimePolicyAssignmentCard({
  settings,
  today,
}: {
  settings: TimeAccountSettingsData;
  today: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Individuelle Regeln</CardTitle>
        <CardDescription>
          Standardmäßig gilt die Organisationsregel. Bei Bedarf kann für einzelne Mitarbeitende eine
          datumswirksame Ausnahme festgelegt werden. Ein Klick auf eine Regel weist sie zu.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {settings.policies.length < 2 ? (
          <p className="text-sm text-muted-foreground">
            Lege zuerst einen weiteren Regelsatz an, um eine individuelle Ausnahme zuzuweisen.
          </p>
        ) : (
          <PersonTable
            heads={[
              { label: 'Mitarbeiter' },
              { label: 'Regel' },
              { label: 'Gültig ab', className: 'w-48' },
              { label: 'Grund' },
            ]}
            renderPeople={(layout) =>
              settings.employees.map((employee) => (
                <EmployeeTimePolicyAssignment
                  key={employee.employeeRecordId}
                  employee={employee}
                  policies={settings.policies}
                  today={today}
                  layout={layout}
                />
              ))
            }
          />
        )}
      </CardContent>
    </Card>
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
      <div className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="requestId" value={request.id} />
        <input type="hidden" name="expectedVersion" value={request.version} />
        <p className="text-action text-muted-foreground">{AWAITING_OTHER_PERSON}</p>
        <TimeAccountSubmitButton
          variant="outline"
          size="sm"
          isPending={isPending}
          pendingValue={pendingValue}
          pendingLabel="Antrag wird zurückgezogen"
        >
          Zurückziehen
        </TimeAccountSubmitButton>
      </div>
      <ErrorText className="mt-2">{error}</ErrorText>
    </form>
  );
}

/** 200 px beside the buttons. The phone's grid ignores it and gives the field the whole width. */
const REASON_WIDTH = { flex: '0 0 calc(var(--spacing) * 50)' };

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
      <div className="grid gap-2 md:flex">
        <div style={REASON_WIDTH}>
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
        </div>
        <div className="grid grid-cols-2 gap-2 md:flex md:h-9 md:items-center">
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
        </div>
      </div>
      <ErrorText className="mt-2">{error}</ErrorText>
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
    <ListRow variant="result" className="flex flex-col gap-x-4 gap-y-2 md:flex-row md:justify-between">
      <div className="min-w-0 wrap-anywhere">
        <p className="text-sm font-semibold">
          {request.employeeName} · {formatMinutes(request.minutes)}
        </p>
        <p className="text-action text-muted-foreground">
          {ADJUSTMENT_KIND_LABELS[request.kind]} · {formatGermanDate(request.effectiveDate)} ·{' '}
          {request.reason}
        </p>
      </div>
      {canApprove ? (
        <PendingDecisionForm request={request} />
      ) : request.ownProposal ? (
        <OwnPendingTimeAccountAdjustment request={request} />
      ) : (
        <p className="text-action text-muted-foreground">{AWAITING_OTHER_PERSON}</p>
      )}
    </ListRow>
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
