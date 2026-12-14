'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DatePicker } from '@/components/ui/date-picker';
import { ErrorText } from '@/components/ui/error-text';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import {
  recordMaintenanceBillingDecision,
  reverseMaintenanceBillingDecision,
} from '@/lib/maintenance/billing-actions';
import {
  isMaintenanceBillingAccessRefusal,
  type MaintenanceBillingRow,
} from '@/lib/maintenance/billing-types';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { parseIsoLocalDate, toLocalDateString } from '@/lib/utils';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

export type BillingTarget = {
  row: MaintenanceBillingRow;
  kind: 'in_sykasoft_abgerechnet' | 'nicht_abzurechnen' | 'reversal';
};
const labels = {
  in_sykasoft_abgerechnet: 'In Sykasoft abgerechnet',
  nicht_abzurechnen: 'Nicht abrechnen',
  reversal: 'Zurücknehmen',
};

type BillingDialogProps = {
  target: BillingTarget;
  onClose: () => void;
  onSaving: () => void;
  /** A refused or lost save: the list takes its row back and the dialog shows why. */
  onFailed: (revertMessage: string, show: (message: string) => void) => void;
  onDenied: () => void;
  onSaved: () => void;
};

async function saveBillingTarget(
  target: BillingTarget,
  key: string,
  values: { invoiceNumber: string; billingDay: string; reason: string },
) {
  const { invoiceNumber, billingDay, reason } = values;
  const input = { jobId: target.row.job_id, idempotencyKey: key };
  return target.kind === 'reversal'
    ? await reverseMaintenanceBillingDecision({ ...input, decisionId: target.row.decision_id, reason })
    : await recordMaintenanceBillingDecision(
        target.kind === 'in_sykasoft_abgerechnet'
          ? { ...input, kind: target.kind, invoiceNumber, billingDay }
          : { ...input, kind: target.kind, reason },
      );
}

function useBillingDecision({ target, onSaving, onFailed, onDenied, onSaved }: BillingDialogProps) {
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [billingDay, setBillingDay] = useState(getBusinessTodayIso);
  const [reason, setReason] = useState('');
  // Keep the key after a lost response; a changed form is a new intent.
  const [attempt, setAttempt] = useState({ fingerprint: '', key: crypto.randomUUID() });
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = useServerAction(async (key: string) => {
    onSaving();
    try {
      const result = await saveBillingTarget(target, key, { invoiceNumber, billingDay, reason });
      if (!result.success) {
        if (isMaintenanceBillingAccessRefusal(result.error)) {
          onDenied();
          return;
        }
        onFailed(
          describeFailure(
            result,
            {
              maintenance_billing_stale:
                'Der Besuch wurde inzwischen anders abgerechnet. Lade die Liste neu.',
              maintenance_billing_visit_not_found: 'Der abgeschlossene Wartungsbesuch wurde nicht gefunden.',
            },
            'Die Entscheidung konnte nicht gespeichert werden. Versuche es erneut.',
          ),
          setError,
        );
        return;
      }
      onSaved();
    } catch (error) {
      if (isMaintenanceBillingAccessRefusal(error)) {
        onDenied();
        return;
      }
      onFailed('Die Antwort ist ausgeblieben. Versuche es erneut.', setError);
    }
  });
  const errors =
    target.kind === 'in_sykasoft_abgerechnet'
      ? {
          'billing-number': invoiceNumber.trim().length > 60 ? 'Gib höchstens 60 Zeichen ein.' : undefined,
          'billing-day': billingDay ? undefined : 'Wähle ein Datum.',
        }
      : {
          'billing-reason':
            reason.trim().length < 3 ? 'Gib eine Begründung mit mindestens 3 Zeichen ein.' : undefined,
        };
  function submit(event: FormEvent) {
    event.preventDefault();
    setAttempted(true);
    if (focusFirstInvalidField(errors)) return;
    const fingerprint = JSON.stringify({ invoiceNumber, billingDay, reason });
    const next = attempt.fingerprint === fingerprint ? attempt : { fingerprint, key: crypto.randomUUID() };
    setAttempt(next);
    void run(next.key);
  }
  return {
    invoiceNumber,
    setInvoiceNumber,
    billingDay,
    setBillingDay,
    reason,
    setReason,
    attempted,
    errors,
    error,
    isPending,
    submit,
  };
}

function BillingFields({
  target,
  form,
}: {
  target: BillingTarget;
  form: ReturnType<typeof useBillingDecision>;
}) {
  const {
    invoiceNumber,
    setInvoiceNumber,
    billingDay,
    setBillingDay,
    reason,
    setReason,
    attempted,
    errors,
    isPending,
  } = form;
  return (
    <>
      {target.kind === 'in_sykasoft_abgerechnet' ? (
        <>
          <Field
            label="Rechnungsnummer in Sykasoft (optional)"
            htmlFor="billing-number"
            error={attempted ? errors['billing-number'] : undefined}
          >
            <Input
              value={invoiceNumber}
              onChange={(event) => setInvoiceNumber(event.target.value)}
              maxLength={60}
              disabled={isPending}
            />
          </Field>
          <Field
            label="Datum"
            htmlFor="billing-day"
            required
            error={attempted ? errors['billing-day'] : undefined}
          >
            <DatePicker
              value={parseIsoLocalDate(billingDay)}
              onChange={(day) => setBillingDay(day ? toLocalDateString(day) : '')}
              disabled={isPending}
            />
          </Field>
        </>
      ) : (
        <Field
          label="Begründung"
          htmlFor="billing-reason"
          required
          error={attempted ? errors['billing-reason'] : undefined}
        >
          <Textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={1000}
            disabled={isPending}
          />
        </Field>
      )}
    </>
  );
}

export function MaintenanceBillingDialog(props: BillingDialogProps) {
  const { target, onClose } = props;
  const form = useBillingDecision(props);
  const { submit, isPending, error } = form;
  return (
    <Dialog
      open
      pending={isPending}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <form onSubmit={submit} className="contents" noValidate>
          <DialogHeader>
            <DialogTitle>{labels[target.kind]}</DialogTitle>
            <DialogDescription>
              Wartungsbesuch {target.row.job_number}. Die Entscheidung bleibt im Verlauf erhalten.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <BillingFields target={target} form={form} />
            <ErrorText>{error}</ErrorText>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={isPending} onClick={onClose}>
              Abbrechen
            </Button>
            <Button type="submit" pending={isPending}>
              {labels[target.kind]}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
