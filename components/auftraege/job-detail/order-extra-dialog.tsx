'use client';

import { useState, type FormEvent } from 'react';

import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { usePayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { usePendingTask } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@/lib/action-messages';
import { decideOrderExtra } from '@/lib/orders/extra-actions';
import type { OfficeExtraStepInput, OfficeOrderExtra } from '@/lib/orders/extra-types';
import { centsToEuroInput, parseEuroCents } from '@/lib/price-catalog/money';
import { focusFirstInvalidField, REASON_MIN_3_MESSAGE } from '@/lib/ui/field-validation';

/** The office's step the dialog records: a price, a release, a dispute or a decline. */
export type OrderExtraDialogStep = 'price' | 'released' | 'disputed' | 'declined';

const FIELD = {
  amount: 'order-extra-amount',
  agreed: 'order-extra-agreed',
  reason: 'order-extra-reason',
} as const;

const TITLES: Readonly<Record<OrderExtraDialogStep, string>> = {
  price: 'Preis erfassen',
  released: 'Nachtrag freigeben',
  disputed: 'Als strittig markieren',
  declined: 'Nachtrag ablehnen',
};

const DONE: Readonly<Record<OrderExtraDialogStep, string>> = {
  price: 'Der Preis ist erfasst.',
  released: 'Der Nachtrag ist freigegeben.',
  disputed: 'Der Nachtrag ist als strittig markiert.',
  declined: 'Der Nachtrag ist abgelehnt.',
};

const FAILED = 'Der Schritt konnte nicht gespeichert werden. Versuche es erneut.';
const FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  order_extra_changed: 'Der Nachtrag wurde inzwischen geändert. Schließe den Dialog und prüfe ihn erneut.',
  order_extra_unchanged: 'Der Nachtrag steht schon so. Es gibt nichts zu speichern.',
  order_extra_not_found: 'Der Nachtrag wurde nicht gefunden.',
  order_extra_withdrawn: 'Der Nachweis wurde zurückgezogen. Der Nachtrag wartet auf eine neue Einreichung.',
};

type StepValues = { amount: string; agreed: boolean; reason: string };

/** The action's input for the step, without its attempt key; the amount is checked before. */
function stepInput(
  extra: OfficeOrderExtra,
  step: OrderExtraDialogStep,
  values: StepValues,
  amountCents: number,
): OfficeExtraStepInput {
  const base = { extraId: extra.id, expectedVersion: extra.version };
  const reason = values.reason.trim();
  if (step === 'price') return { ...base, step: values.agreed ? 'agreed' : 'priced', amountCents };
  if (step === 'released') return { ...base, step, ...(reason ? { reason } : {}) };
  return { ...base, step, reason };
}

type DialogProps = {
  extra: OfficeOrderExtra;
  /** The page's Nachträge: the action's render carries new ones, which settle the step. */
  extras: readonly OfficeOrderExtra[];
  step: OrderExtraDialogStep;
  onClose: () => void;
};

function useOrderExtraStep({ extra, extras, step, onClose }: DialogProps) {
  const { showBanner } = useBanner();
  const settle = useSettleOnChange(extras);
  const attempt = usePayloadAttemptKey();
  const { run, isPending } = usePendingTask();
  const [values, setValues] = useState<StepValues>({
    amount: centsToEuroInput(extra.amountCents),
    agreed: extra.priceStatus === 'agreed',
    reason: '',
  });
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amountCents = parseEuroCents(values.amount);
  const reasonRequired = step === 'disputed' || step === 'declined';
  const reason = values.reason.trim();
  const errors = {
    [FIELD.amount]:
      step === 'price' && typeof amountCents !== 'number'
        ? 'Gib einen Betrag ein, zum Beispiel 450,00.'
        : undefined,
    [FIELD.reason]: (reasonRequired || reason !== '') && reason.length < 3 ? REASON_MIN_3_MESSAGE : undefined,
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    if (focusFirstInvalidField(errors)) return;
    void run(async () => {
      setError(null);
      const input = stepInput(extra, step, values, amountCents ?? 0);
      const since = settle.markChange();
      const result = await decideOrderExtra({
        ...input,
        attemptKey: attempt.keyFor(JSON.stringify(input)),
      }).catch(() => null);
      if (!result?.success) {
        setError(result ? describeFailure(result.error, FAILURE_MESSAGES, FAILED) : FAILED);
        return;
      }
      attempt.settle();
      // A view that did not settle already says so; success shows only for a settled view.
      if (await settle.confirmChange(since)) showBanner({ variant: 'success', message: DONE[step] });
      onClose();
    });
  };
  const update = (patch: Partial<StepValues>) => setValues((current) => ({ ...current, ...patch }));
  const shown: Partial<typeof errors> = attempted ? errors : {};
  return { values, update, reasonRequired, errors: shown, error, isPending, submit };
}

function OrderExtraFields({
  step,
  form,
}: {
  step: OrderExtraDialogStep;
  form: ReturnType<typeof useOrderExtraStep>;
}) {
  const { values, update, errors, isPending, reasonRequired } = form;
  if (step !== 'price') {
    return (
      <Field
        label={reasonRequired ? 'Begründung' : 'Notiz (optional)'}
        htmlFor={FIELD.reason}
        required={reasonRequired}
        error={errors[FIELD.reason]}
      >
        <Textarea
          value={values.reason}
          onChange={(event) => update({ reason: event.target.value })}
          maxLength={1000}
          disabled={isPending}
        />
      </Field>
    );
  }
  return (
    <>
      <Field label="Betrag netto in €" htmlFor={FIELD.amount} required error={errors[FIELD.amount]}>
        <Input
          inputMode="decimal"
          value={values.amount}
          onChange={(event) => update({ amount: event.target.value })}
          disabled={isPending}
        />
      </Field>
      <div className="flex items-center gap-2">
        <Checkbox
          id={FIELD.agreed}
          checked={values.agreed}
          onCheckedChange={(checked) => update({ agreed: checked === true })}
          disabled={isPending}
        />
        <Label htmlFor={FIELD.agreed}>Mit dem Kunden vereinbart</Label>
      </div>
    </>
  );
}

/**
 * One office step on a Nachtrag. „Freigegeben“ releases it for execution and
 * later billing inside the company; the dialog says nothing about what the
 * customer owes. Each step is a new history entry; nothing earlier changes.
 */
export function OrderExtraDialog(props: DialogProps) {
  const { extra, step, onClose } = props;
  const form = useOrderExtraStep(props);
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
            <DialogTitle>{TITLES[step]}</DialogTitle>
            <DialogDescription>{`„${extra.title}“. Der Schritt bleibt im Verlauf erhalten.`}</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <OrderExtraFields step={step} form={form} />
            <ErrorText>{error}</ErrorText>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={isPending} onClick={onClose}>
              Abbrechen
            </Button>
            <Button type="submit" pending={isPending}>
              {TITLES[step]}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
