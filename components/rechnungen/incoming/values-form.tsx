import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLeavePageWarning } from '@/components/dokumente/document-upload-rows';
import { DiscardQuestion } from '@/components/shared/metadata-discard-question';
import { FormLayout, type EmbeddedFormState } from '@/components/shared/form-layout';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { useFormDraft } from '@/hooks/use-form-draft';
import { useServerAction } from '@/hooks/use-server-action';
import type { IncomingSnapshot } from '@/lib/incoming-invoices/record-read';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import { reviewIncomingInvoice } from '@/lib/incoming-invoices/review-actions';
import { buildInvoiceRevision } from '@/lib/incoming-invoices/typed-values';
import { invoiceRefusalText } from '@/lib/incoming-invoices/write-refusals';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { InvoiceDuplicateNotice, type ReviewMatches } from './duplicate-notice';
import { InvoiceSupplierDialog } from './supplier-dialog';
import { IncomingValues } from './values';
import { invoiceFields, changedInvoiceFields, InvoiceFields, type ReviewErrors } from './values-form-fields';

function useReviewExit(dirty: boolean, close: () => void) {
  const [leave, setLeave] = useState<(() => void) | null>(null);
  const router = useRouter();
  useLeavePageWarning(dirty);
  useEffect(() => {
    if (!dirty) return;
    function guard(e: MouseEvent) {
      const link = e.target instanceof Element ? e.target.closest('a') : null;
      if (
        !link ||
        link.target ||
        link.download ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey ||
        link.origin !== location.origin
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      setLeave(() => () => router.push(link.href));
    }
    document.addEventListener('click', guard, true);
    return () => document.removeEventListener('click', guard, true);
  }, [dirty, router]);
  return {
    cancel: () => (dirty ? setLeave(() => close) : close()),
    question: (
      <DiscardQuestion
        open={!!leave}
        onOpenChange={(open) => !open && setLeave(null)}
        onDiscard={() => leave?.()}
        onCloseAutoFocus={undefined}
      />
    ),
  };
}

function useReviewForm({
  snapshot,
  organizationId,
  assign,
  close,
}: {
  snapshot: IncomingSnapshot;
  organizationId: string;
  assign: boolean;
  close: () => void;
}) {
  const { record } = snapshot;
  const [initial] = useState(() => invoiceFields(snapshot, assign));
  const { draft, edited, edit } = useFormDraft(() => initial);
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(reviewIncomingInvoice);
  const [attemptKey] = useState(() => crypto.randomUUID());
  const [errors, setErrors] = useState<ReviewErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [matches, setMatches] = useState<ReviewMatches>([]);
  const [current, setCurrent] = useState<InvoiceRecord | null>(null);
  const { cancel, question } = useReviewExit(edited, close);
  const override = matches.length > 0;
  function change(patch: Partial<typeof draft>) {
    edit(patch);
    if (!errors.serviceEnd && !errors.prepaid) setErrors({});
    setError(null);
    if (!('reason' in patch)) setMatches([]);
  }
  async function save() {
    if (current || isPending) return;
    const edits = changedInvoiceFields(initial, draft);
    const check = buildInvoiceRevision(record.values, edits);
    const problems: ReviewErrors = check.ok ? {} : check.errors;
    if (!draft.supplier.id) problems.supplier = 'Wähle einen Lieferanten aus.';
    if (override && !draft.reason.trim()) problems.reason = invoiceRefusalText('reason_required');
    setErrors(problems);
    if (Object.keys(problems).length) {
      requestAnimationFrame(() => focusFirstInvalidField(problems));
      return;
    }
    const result = await run({
      organizationId,
      invoiceId: record.id,
      version: record.version,
      attemptKey,
      edits,
      ...(override && { duplicateOf: { invoiceIds: matches.map((m) => m.id), reason: draft.reason.trim() } }),
    }).catch(() => null);
    if (result?.success) {
      showBanner({ variant: 'success', message: assign ? 'Lieferant zugeordnet.' : 'Werte gespeichert.' });
      close();
      return;
    }
    if (result && 'knownInvoices' in result) setMatches(result.knownInvoices);
    if (result && 'current' in result) setCurrent(result.current);
    setError(invoiceRefusalText(result?.error ?? 'save_failed'));
  }
  return { draft, change, save, cancel, question, override, errors, error, isPending, current, matches };
}

export function InvoiceValuesForm(props: Parameters<typeof useReviewForm>[0]) {
  const { snapshot, assign } = props;
  const { record } = snapshot;
  const { draft, change, save, cancel, question, override, errors, error, isPending, current, matches } =
    useReviewForm(props);
  const form: EmbeddedFormState = {
    kind: 'ready',
    onSubmit: () => void save(),
    submit: {
      label: override ? 'Trotzdem aufnehmen' : assign ? 'Zuordnen' : 'Werte speichern',
      pending: isPending,
      requiresSeparateClick: override,
      disabled: !!current,
    },
    error: current ? invoiceRefusalText('stale_version') : error,
    sections: [
      {
        fields: (
          <>
            <InvoiceFields
              snapshot={snapshot}
              draft={draft}
              edit={change}
              disabled={isPending}
              errors={errors}
            />
            {override && (
              <InvoiceDuplicateNotice
                matches={matches}
                reason={draft.reason}
                change={(reason) => change({ reason })}
                pending={isPending}
                error={errors.reason}
              />
            )}
            {current && (
              <>
                <strong>Jetzt gespeichert</strong>
                {current.values && (
                  <>
                    <span>{current.values.supplier_name}</span>
                    <IncomingValues values={current.values} />
                  </>
                )}
                <Button type="button" variant="outline" onClick={cancel}>
                  Neue Fassung öffnen
                </Button>
              </>
            )}
          </>
        ),
      },
    ],
  };
  return (
    <>
      {assign ? (
        <InvoiceSupplierDialog values={record.values} close={cancel} form={form} />
      ) : (
        <FormLayout state={form} {...(record.values && { cancel })} />
      )}
      {question}
    </>
  );
}
