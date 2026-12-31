import { useEffect, useLayoutEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLeavePageWarning } from '@/components/dokumente/document-upload-rows';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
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
import { createChangeSettlement } from '@/lib/ui/change-settlement';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { InvoiceDuplicateNotice, type ReviewMatches } from './duplicate-notice';
import { InvoiceSupplierDialog } from './supplier-dialog';
import { IncomingValues } from './values';
import { invoiceFields, changedInvoiceFields, InvoiceFields, type ReviewErrors } from './values-form-fields';

function useReviewExit(
  dirty: boolean,
  pending: boolean,
  close: () => void,
  finish: (latest: boolean) => void,
) {
  const [leave, setLeave] = useState<{ href?: string; latest?: boolean } | null>(null);
  const router = useRouter();
  useLeavePageWarning(dirty);
  useEffect(() => {
    if (!dirty) return;
    function guard(e: MouseEvent) {
      const link = e.target instanceof Element ? e.target.closest('a') : null;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (!link || link.target || link.download || link.origin !== location.origin) return;
      e.preventDefault();
      e.stopPropagation();
      setLeave({ href: link.href });
    }
    document.addEventListener('click', guard, true);
    return () => document.removeEventListener('click', guard, true);
  }, [dirty]);
  return {
    cancel: (latest = false) => (dirty ? setLeave({ latest }) : finish(latest)),
    question: (
      <ConfirmActionDialog
        title="Ungespeicherte Änderungen verwerfen?"
        description={
          leave?.latest
            ? 'Deine Eingaben gehen verloren, wenn du die neue Fassung öffnest.'
            : 'Deine Eingaben gehen verloren, wenn du die Bearbeitung beendest.'
        }
        confirmLabel={leave?.latest ? 'Verwerfen und öffnen' : 'Verwerfen'}
        closesAtOnce
        confirmDisabled={pending}
        open={!!leave && dirty}
        onOpenChange={(open) => !open && setLeave(null)}
        onConfirm={() => {
          if (!leave?.href) return finish(!!leave?.latest);
          close();
          router.push(leave.href);
        }}
      />
    ),
  };
}

const refreshFailure = 'Die Ansicht ist noch nicht aktuell. Versuche es erneut.';

function useReviewRefresh(shownVersion: number, close: () => void, assign: boolean) {
  const [targetVersion, setTargetVersion] = useState(0);
  const [timedOut, setTimedOut] = useState(false);
  const { showBanner } = useBanner();
  const router = useRouter();
  const waiting = shownVersion < targetVersion;
  useEffect(() => {
    if (targetVersion && !waiting) close();
  }, [targetVersion, waiting, close]);
  // An intermediate revision must neither settle the wait nor restart its deadline.
  useEffect(() => {
    if (!waiting) return;
    if (timedOut) {
      if (!assign) return showBanner({ variant: 'error', message: refreshFailure });
      return;
    }
    const settlement = createChangeSettlement();
    void settlement.wait(15_000).then((outcome) => {
      if (outcome === 'timed-out') setTimedOut(true);
    });
    return settlement.cancel;
  }, [waiting, timedOut, assign, showBanner]);
  function retry() {
    setTimedOut(false);
    router.refresh();
  }
  return {
    targetVersion,
    waitFor: setTargetVersion,
    retry: timedOut ? retry : null,
    error: timedOut && assign ? refreshFailure : null,
  };
}

function useReviewForm(props: {
  snapshot: IncomingSnapshot;
  shownVersion: number;
  setBusy: (busy: boolean) => void;
  organizationId: string;
  assign: boolean;
  close: () => void;
}) {
  const { snapshot, organizationId, assign, close, shownVersion, setBusy } = props;
  const { record } = snapshot;
  const [initial] = useState(() => invoiceFields(snapshot, assign));
  const { draft, edited, edit } = useFormDraft(() => initial);
  const { showBanner } = useBanner();
  const { run, isPending: writing } = useServerAction(reviewIncomingInvoice);
  const refresh = useReviewRefresh(shownVersion, close, assign);
  const locked = writing || !!refresh.targetVersion;
  useLayoutEffect(() => setBusy(edited || locked), [edited, locked, setBusy]);
  const [attemptKey] = useState(() => crypto.randomUUID());
  const [errors, setErrors] = useState<ReviewErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [matches, setMatches] = useState<ReviewMatches>([]);
  const [current, setCurrent] = useState<InvoiceRecord | null>(null);
  const [dismissed, setDismissed] = useState(false);
  function finish(latest: boolean) {
    if (writing) return;
    if (current) refresh.waitFor(current.version);
    else if (!refresh.targetVersion) return close();
    // Dismiss only the dialog. The step keeps the same revision lock and refresh deadline.
    if (assign && !latest) setDismissed(true);
  }
  const exit = useReviewExit(edited && !refresh.targetVersion, locked, close, finish);
  const override = matches.length > 0;
  function change(patch: Partial<typeof draft>) {
    edit(patch);
    if (!errors.serviceEnd && !errors.prepaid) setErrors({});
    else if ('invoiceNumber' in patch && errors.invoiceNumber) {
      const remaining = { ...errors };
      delete remaining.invoiceNumber;
      setErrors(remaining);
    }
    setError(null);
    if (!('reason' in patch)) setMatches([]);
  }
  async function save() {
    if (current || locked) return;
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
      refresh.waitFor(result.version);
      return;
    }
    if (result && 'knownInvoices' in result) setMatches(result.knownInvoices);
    if (result && 'current' in result) setCurrent(result.current);
    setError(result && 'knownInvoices' in result ? null : invoiceRefusalText(result?.error ?? 'save_failed'));
  }
  return { exit, draft, change, save, errors, error, locked, current, matches, edited, refresh, dismissed };
}

export function InvoiceValuesForm(props: Parameters<typeof useReviewForm>[0]) {
  const { snapshot, assign } = props;
  const review = useReviewForm(props);
  const { draft, change, save, errors, error, locked, current, matches, refresh } = review;
  const { cancel, question } = review.exit;
  const { retry, targetVersion } = refresh;
  const showRefresh = !!current || !!retry || (assign && !!targetVersion);
  const refreshButton = (
    <Button
      type="button"
      variant="outline"
      data-focus-key={assign ? 'invoice-supplier' : undefined}
      pending={locked && !retry}
      onClick={retry ?? (() => cancel(true))}
    >
      {retry ? 'Erneut versuchen' : 'Neue Fassung öffnen'}
    </Button>
  );
  if (review.dismissed)
    return (
      <>
        <p role="status">{refresh.error ?? 'Die Rechnung wird aktualisiert.'}</p>
        {refreshButton}
      </>
    );
  const override = matches.length > 0;
  const canCancel = !targetVersion && (snapshot.record.values || review.edited);
  const duplicate = { matches, reason: draft.reason, pending: locked, error: errors.reason };
  const fields = (
    <>
      <InvoiceFields {...{ snapshot, draft, errors }} edit={change} disabled={locked} />
      {override && <InvoiceDuplicateNotice {...duplicate} change={(reason) => change({ reason })} />}
      {current && (
        <>
          <strong>Jetzt gespeichert</strong>
          {current.values?.supplier_name && <span>{current.values.supplier_name}</span>}
          {current.values && <IncomingValues values={current.values} />}
        </>
      )}
      {showRefresh && refreshButton}
    </>
  );
  const form: EmbeddedFormState = {
    kind: 'ready',
    onSubmit: () => void save(),
    submit: {
      label: override ? 'Trotzdem aufnehmen' : assign ? 'Zuordnen' : 'Werte speichern',
      pending: locked && !showRefresh,
      requiresSeparateClick: override,
      disabled: showRefresh,
    },
    error: targetVersion ? refresh.error : current ? invoiceRefusalText('stale_version') : error,
    sections: [{ fields }],
  };
  return (
    <>
      {assign ? (
        <InvoiceSupplierDialog values={snapshot.record.values} close={cancel} form={form} />
      ) : (
        <FormLayout state={form} {...(canCancel && { cancel: () => cancel() })} />
      )}
      {question}
    </>
  );
}
