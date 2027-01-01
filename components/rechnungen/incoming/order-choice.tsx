import { useState } from 'react';
import { describeFailure } from '@werkflow/copy/action-messages';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { Field } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useBanner } from '@/components/ui/banner';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import { usePendingTask } from '@/hooks/use-server-action';
import { linkSupplierInvoiceOrder } from '@/lib/incoming-invoices/order-link-actions';
import { invoiceOrderRefusals } from '@/lib/incoming-invoices/order-link-refusals';
import { ownWrites } from '@/lib/realtime/own-writes';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

const failure = 'Die Bestellung konnte nicht zugeordnet werden. Versuche es erneut.';
const field = 'incoming-order';

export function InvoiceOrderChoice({ invoiceId, onClose }: { invoiceId: string; onClose: () => void }) {
  const { showBanner } = useBanner();
  // A key belongs to its order: an unanswered link may already stand, and another order must not repeat it.
  const [keys] = useState(() => new Map<string, string>());
  const [orderId, select] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options = useJobEntityOptions(
    { kind: 'supplier-invoice-orders', supplierInvoiceId: invoiceId },
    orderId ? [orderId] : [],
  );
  const { run, isPending } = usePendingTask();
  const missing = orderId ? undefined : 'Wähle eine Bestellung.';
  function submit() {
    setSubmitted(true);
    if (focusFirstInvalidField({ [field]: missing })) return;
    void run(async () => {
      setError(null);
      const attemptKey = keys.get(orderId) ?? crypto.randomUUID();
      keys.set(orderId, attemptKey);
      const result = await ownWrites
        .track(linkSupplierInvoiceOrder({ invoiceId, orderId, attemptKey }))
        .catch(() => null);
      if (!result?.success) {
        setError(result ? describeFailure(result.error, invoiceOrderRefusals, failure) : failure);
        return;
      }
      showBanner({ variant: 'success', message: 'Bestellung zugeordnet.' });
      onClose();
    });
  }
  const fields = (
    <Field density="form" label="Bestellung" htmlFor={field} required error={submitted ? missing : undefined}>
      <SearchableSelect
        {...options}
        id={field}
        value={orderId}
        onChange={(value) => {
          select(value);
          setError(null);
        }}
        disabled={isPending}
        placeholder="Bestellung wählen…"
        searchPlaceholder="Nummer, Auftrag oder Projekt…"
        emptyMessage="Keine Bestellung gefunden"
      />
    </Field>
  );
  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && onClose()}
      title="Bestellung zuordnen"
      size="md"
      description="Wähle eine Bestellung dieses Lieferanten."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: submit,
          submit: { label: 'Zuordnen', pending: isPending },
          error,
          sections: [{ fields }],
        },
      }}
    />
  );
}
