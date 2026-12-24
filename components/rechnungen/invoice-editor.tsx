'use client';

import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';

import { FormLayout } from '@/components/shared/form-layout';
import { Section } from '@/components/shared/section';
import { useBanner } from '@/components/ui/banner';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { Separator } from '@/components/ui/separator';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { saveInvoiceDraft } from '@/lib/invoices/actions';
import { draftAmounts, type DraftAmounts } from '@/lib/invoices/amounts';
import {
  draftFormOf,
  emptyLine,
  parseDraftForm,
  parseDraftLines,
  type DraftForm,
} from '@/lib/invoices/draft-form';
import type { InvoiceRelease } from '@/lib/invoices/release';
import { INVOICES_CRUMB, isInstalment, type InvoiceDetail } from '@/lib/invoices/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { InvoiceCatalogLine } from './invoice-catalog-line';
import { InvoiceChainRows } from './invoice-chain';
import { DraftFacts, NewerDraftNotice } from './invoice-draft-frame';
import { DeductionsContent } from './invoice-deductions';
import { INVOICE_FAILURE_MESSAGES } from './invoice-failure-messages';
import { InstalmentsContent } from './invoice-instalments';
import { IssueFindings } from './invoice-issue';
import { InvoiceLinesFields } from './invoice-lines-fields';
import { hasPrepaymentSkonto, PrepaymentSkontoContent } from './invoice-prepayment-skonto';
import { invoiceParties, invoiceTables } from './invoice-record-regions';
import { InvoiceReturnNotice } from './invoice-release';
import { InvoiceStatusBadge } from './invoice-status-badge';
import { InvoiceTermsFields, InvoiceTextFields } from './invoice-terms-fields';
import { InvoiceTotals } from './invoice-totals';
import { useDraftSteps } from './use-draft-steps';

const SAVE_FAILED = INVOICE_FAILURE_MESSAGES.save_failed ?? '';

/** The live amounts of the lines as typed; null while one cannot be read or the line rule refuses it. */
function liveAmounts(form: DraftForm): DraftAmounts | null {
  const lines = parseDraftLines(form.lines);
  if (!lines) return null;
  try {
    return draftAmounts(lines);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/** What the last save answered, and the save itself: a refused one keeps the text and marks its fields. */
function useDraftSave(invoice: InvoiceDetail, draft: ReturnType<typeof useDraftState>) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();
  const parsed = parseDraftForm(draft.form);

  const save = (event: FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    if (!parsed.ok) {
      focusFirstInvalidField(parsed.errors);
      return;
    }
    const submittedRevision = draft.revision();
    void run(async () => {
      setError(null);
      const result = await saveInvoiceDraft({
        invoiceId: invoice.id,
        expectedVersion: draft.baseVersion,
        attemptKey: draft.attemptKey,
        terms: parsed.terms,
        lines: parsed.lines,
      }).catch(() => null);
      if (!result?.success) {
        setError(result ? describeFailure(result.error, INVOICE_FAILURE_MESSAGES, SAVE_FAILED) : SAVE_FAILED);
        return;
      }
      draft.markSaved(result.version, submittedRevision);
      setAttempted(false);
      showBanner({ variant: 'success', message: 'Entwurf gespeichert.' });
      router.refresh();
    });
  };
  return {
    save,
    error,
    clearError: () => setError(null),
    errors: attempted && !parsed.ok ? parsed.errors : {},
    isPending,
  };
}

/** What stands beside the lines of an instalment, a Schlussrechnung or a correction, to read. */
function readSections(invoice: InvoiceDetail) {
  return {
    settlement: [
      ...(hasPrepaymentSkonto(invoice)
        ? [{ title: 'Skonto für Anzahlung', fields: <PrepaymentSkontoContent invoice={invoice} editable /> }]
        : []),
      ...(invoice.kind === 'schlussrechnung'
        ? [{ title: 'Abzüge', fields: <DeductionsContent invoice={invoice} /> }]
        : []),
    ],
    related: [
      ...(isInstalment(invoice.kind)
        ? [{ title: 'Anzahlungen und Abschläge', fields: <InstalmentsContent invoice={invoice} /> }]
        : []),
      ...(invoice.chain.length > 1
        ? [{ title: 'Storno und Korrektur', fields: <InvoiceChainRows invoice={invoice} /> }]
        : []),
    ],
  };
}

/** „Positionen“: the lines as typed, the catalog's entry for a new one, and the totals they give. */
function usePositionsSection(
  { form, setForm }: ReturnType<typeof useDraftState>,
  { errors, isPending }: Pick<ReturnType<typeof useDraftSave>, 'errors' | 'isPending'>,
) {
  const [nextKey, setNextKey] = useState(0);
  const amounts = liveAmounts(form);
  return {
    title: 'Positionen',
    count: form.lines.length,
    action: {
      label: 'Position hinzufügen',
      icon: Plus,
      variant: 'outline',
      // A line added now would miss the save and stand under „Entwurf gespeichert.“ all the same.
      disabled: isPending,
      onClick: () => {
        setForm({ ...form, lines: [...form.lines, emptyLine(`new-${nextKey}`)] });
        setNextKey(nextKey + 1);
      },
    },
    fields: (
      <>
        <InvoiceLinesFields
          lines={form.lines}
          lineNetCents={form.lines.map((_line, index) => amounts?.lineNetCents[index] ?? null)}
          onChange={(lines) => setForm({ ...form, lines })}
          errors={errors}
          disabled={isPending}
        />
        <Separator />
        <InvoiceCatalogLine
          onAdd={(line) => setForm((current) => ({ ...current, lines: [...current.lines, line] }))}
          disabled={isPending}
        />
        <InvoiceTotals amounts={amounts} />
      </>
    ),
  } as const;
}

/**
 * A draft's page, one form: its lines and terms with their totals. The totals
 * follow every keystroke through the invoice core; „Speichern“ sends the whole
 * draft, and the server computes and stores the amounts again. Another
 * session's save shows here at once while nothing is typed; with own changes
 * it asks for a reload, and a save from the older version is refused.
 * `submits` is Büro's draft while invoices need a release: it is submitted,
 * not issued. `stale` says the page's last read failed.
 */
export function InvoiceEditor({
  invoice,
  returned,
  submits,
  title,
  stale,
}: {
  invoice: InvoiceDetail;
  returned: InvoiceRelease['returned'];
  submits: boolean;
  title: string;
  stale: boolean;
}) {
  const { refresh } = useRouterRefresh();
  const draft = useDraftState(invoice);
  const { form, setForm } = draft;
  const saving = useDraftSave(invoice, draft);
  const { errors, isPending } = saving;
  const positions = usePositionsSection(draft, saving);
  const steps = useDraftSteps({
    invoice,
    baseVersion: draft.baseVersion,
    unsaved: draft.dirty,
    submits,
    stale,
  });
  const { settlement, related } = readSections(invoice);
  const reload = () => {
    draft.reload();
    saving.clearError();
  };

  return (
    <>
      <FormLayout
        header={{ title, back: INVOICES_CRUMB }}
        state={{
          kind: 'ready',
          badges: <InvoiceStatusBadge status={invoice.status} />,
          ...steps.state,
          stale: { stale, onRetry: async () => refresh() },
          sections: [
            {
              fields: (
                <>
                  <InvoiceReturnNotice returned={returned} />
                  {draft.newerElsewhere && <NewerDraftNotice onReload={reload} />}
                  <IssueFindings findings={steps.findings} />
                  <DraftFacts>
                    {invoiceParties(invoice).map((party) => (
                      <Section key={party.id} density="fact" title={party.title} state={party.state} />
                    ))}
                  </DraftFacts>
                </>
              ),
            },
            positions,
            ...settlement,
            {
              title: 'Leistung und Zahlung',
              fields: (
                <InvoiceTermsFields form={form} onChange={setForm} errors={errors} disabled={isPending} />
              ),
            },
            {
              title: 'Texte',
              fields: <InvoiceTextFields form={form} onChange={setForm} disabled={isPending} />,
            },
            ...related,
          ],
          onSubmit: saving.save,
          submit: { label: 'Speichern', pending: isPending },
          error: saving.error,
        }}
      />
      {steps.dialogs}
    </>
  );
}

/**
 * The editor's text and the version it is based on. Another session's newer
 * version replaces the text while nothing is typed; with own changes it waits
 * for „Neu laden“. Each change takes a new attempt key: only a repeat of the
 * same press answers with the first save.
 */
function useDraftState(invoice: InvoiceDetail) {
  // The facts show the customer's and recipient's names and the work's label, which other sessions change.
  useRealtimeRouterRefresh({
    tables: [...invoiceTables(invoice)],
  });
  const [form, setFormState] = useState(() => draftFormOf(invoice));
  const [baseVersion, setBaseVersion] = useState(invoice.version);
  const [dirty, setDirty] = useState(false);
  const [attemptKey, setAttemptKey] = useState(() => crypto.randomUUID());
  // Counts the changes, so a save marks saved only the text it sent: a catalog line that lands meanwhile stays unsaved.
  const revision = useRef(0);
  const newer = invoice.version > baseVersion;
  if (newer && !dirty) {
    setFormState(draftFormOf(invoice));
    setBaseVersion(invoice.version);
    setDirty(false);
  }
  return {
    form,
    baseVersion,
    attemptKey,
    dirty,
    newerElsewhere: newer && dirty,
    /** An update from an answer that arrives later takes the current text, so edits made meanwhile stay. */
    setForm: (next: DraftForm | ((current: DraftForm) => DraftForm)) => {
      revision.current += 1;
      setFormState(next);
      setDirty(true);
      setAttemptKey(crypto.randomUUID());
    },
    revision: () => revision.current,
    markSaved: (version: number, savedRevision: number) => {
      setBaseVersion(version);
      if (revision.current !== savedRevision) return;
      setDirty(false);
      setAttemptKey(crypto.randomUUID());
    },
    reload: () => {
      setFormState(draftFormOf(invoice));
      setBaseVersion(invoice.version);
      setDirty(false);
    },
  };
}
