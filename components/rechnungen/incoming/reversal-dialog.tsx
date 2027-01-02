import { useState } from 'react';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { useBanner } from '@/components/ui/banner';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { useRouteRetry } from '@/hooks/use-group-read';
import { usePendingTask } from '@/hooks/use-server-action';
import type { SupplierPayments } from '@/lib/incoming-invoices/payment-read';
import { reverseInvoiceEntry } from '@/lib/incoming-invoices/reversal-actions';
import {
  reversalDone,
  reversalFailure,
  reversalTitle,
  unavailableEntries,
  type ReversalTarget,
} from '@/lib/incoming-invoices/reversal-copy';
import type { InvoiceReversals } from '@/lib/incoming-invoices/reversal-read';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import type { EntryMenu } from './reversal-row';
import { useSettledRead, type SettledRead } from './use-settled-read';

const field = 'reversal-reason';
type Closed = { id: string } | 'unknown' | null;
type Props = {
  target: ReversalTarget;
  document: { organizationId: string; invoiceId: string };
  onClose: (closed: Closed) => void;
};

function ReversalDialog({ target, document, onClose }: Props) {
  const { kind, description, ...entry } = target;
  const { showBanner } = useBanner();
  const { run, isPending } = usePendingTask();
  const [attemptKey] = useState(() => crypto.randomUUID());
  const [reason, setReason] = useState('');
  const [attempted, attempt] = useState(false);
  const [failure, setFailure] = useState<{ code: string; uncertain: boolean } | null>(null);
  const uncertain = !!failure?.uncertain;
  const missing = reason.trim() ? undefined : 'Gib einen Grund an.';
  const close = () => onClose(uncertain ? 'unknown' : null);
  function submit() {
    attempt(true);
    if (focusFirstInvalidField({ [field]: missing })) return;
    void run(async () => {
      setFailure((last) => last && { ...last, code: '' });
      const input = { ...document, ...entry, kind, reason: reason.trim(), attemptKey };
      const result = await reverseInvoiceEntry(input).catch(() => null);
      if (result?.success) {
        showBanner({ variant: 'success', message: reversalDone(kind) });
        onClose({ id: result.id });
        return;
      }
      const code = result?.error ?? 'unconfirmed';
      // Only an answer given after the key was checked says that the lost attempt wrote nothing.
      const settled = unavailableEntries.has(code) || code === 'attempt_changed';
      setFailure({ code, uncertain: code === 'unconfirmed' || (uncertain && !settled) });
    });
  }
  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && close()}
      title={reversalTitle(kind)}
      description={description}
      showDescriptionOnPhone
      state={{
        kind: 'form',
        // Closing cancels nothing while the answer is unknown.
        ...(uncertain && {
          cancel: false,
          secondaryAction: { label: 'Schließen', onClick: close, variant: 'ghost' },
        }),
        form: {
          kind: 'ready',
          onSubmit: submit,
          submit: {
            label: uncertain ? 'Erneut versuchen' : 'Zurücknehmen',
            pending: isPending,
            pendingLabel: 'Wird zurückgenommen…',
            disabled: !!failure && unavailableEntries.has(failure.code),
          },
          error: failure?.code ? reversalFailure(kind, failure.code, uncertain) : null,
          sections: [
            {
              fields: (
                <Field density="form" label="Grund" required htmlFor={field} error={attempted && missing}>
                  <Textarea
                    value={reason}
                    disabled={isPending}
                    readOnly={uncertain}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </Field>
              ),
            },
          ],
        },
      }}
    />
  );
}

/** Waits for the reversal the server named, or after a lost answer for any newer read. */
type Waiting = Pick<ReversalTarget, 'kind' | 'entryId'> &
  ({ id: string } | { after: SettledRead<unknown>['source'] });
type Reads = { entries: SettledRead<InvoiceReversals>; payments: SettledRead<SupplierPayments> };

/** The read that shows the entry. Somebody may reopen the document: then it has no payments to wait for. */
const readOf = (kind: ReversalTarget['kind'], { entries, payments }: Reads) =>
  kind === 'setOff' && payments.source ? payments : entries;

function reversalIsShown(waiting: Waiting, reads: Reads) {
  const { entries, payments } = reads;
  const read = readOf(waiting.kind, reads);
  if (!read.answer) return false;
  if ('after' in waiting) return read.source !== waiting.after;
  // A document reopens only once its set-off is taken back.
  if (waiting.kind === 'setOff' && read === entries) return true;
  const ids =
    waiting.kind === 'setOff'
      ? payments.answer?.offsets.map((row) => row.id)
      : [...(entries.answer?.order_links ?? []), ...(entries.answer?.assignments ?? [])].map(
          (row) => row.reversal?.id,
        );
  return !!ids?.includes(waiting.id);
}

/** One reversal at a time. Every entry of the page waits until a read shows its result. */
export function useInvoiceReversals(
  document: Props['document'],
  source: Promise<InvoiceReversals | null> | null,
  payments: Reads['payments'],
) {
  const reads = { entries: useSettledRead(source), payments };
  const { refresh } = useRouteRetry();
  const [target, open] = useState<ReversalTarget | null>(null);
  const [waiting, wait] = useState<Waiting | null>(null);
  if (waiting && reversalIsShown(waiting, reads)) wait(null);
  function close({ kind, entryId }: ReversalTarget, closed: Closed) {
    open(null);
    if (closed === 'unknown') {
      wait({ kind, entryId, after: readOf(kind, reads).source });
      refresh();
    } else if (closed) wait({ kind, entryId, id: closed.id });
  }
  const locked = !!target || !!waiting;
  return {
    answer: reads.entries.answer,
    locked,
    menu: (available: boolean): EntryMenu =>
      available || locked ? { open, saving: waiting?.entryId ?? null } : null,
    dialog: target && (
      <ReversalDialog target={target} document={document} onClose={(closed) => close(target, closed)} />
    ),
  };
}
