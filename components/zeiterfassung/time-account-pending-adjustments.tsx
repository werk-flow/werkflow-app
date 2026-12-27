'use client';

import { useState, type FormEvent } from 'react';
import { Section } from '@/components/shared/section';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ListRow } from '@/components/ui/list-row';
import { ADJUSTMENT_KIND_LABELS } from '@/components/zeiterfassung/time-account-settings-forms';
import { TimeAccountSubmitButton } from '@/components/zeiterfassung/time-account-submit-button';
import { getTimeAccountFailureMessage } from '@/lib/time-accounts/messages';
import type { TimeAccountSettingsData } from '@/lib/time-accounts/queries';
import { formatMinutes } from '@/lib/time-accounts/presentation';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { formatGermanDate } from '@/lib/utils';

import {
  useDecisionForm,
  useWithdrawalForm,
} from '@/components/zeiterfassung/time-account-settings-sections';

const AWAITING_OTHER_PERSON = 'Wartet auf die Freigabe durch eine andere Person.';

type PendingAdjustment = TimeAccountSettingsData['pendingAdjustments'][number];

/** The proposer's own open request: another person decides it, the proposer may withdraw it. */
function OwnPendingTimeAccountAdjustment({ request }: { request: PendingAdjustment }) {
  const { handleSubmit, isPending, pendingValue, error } = useWithdrawalForm();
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
  const { handleSubmit, handleKeyDown, isPending, pendingValue, error, clearError } = useDecisionForm();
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
