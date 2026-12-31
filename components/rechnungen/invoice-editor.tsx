'use client';

import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState, type ReactElement } from 'react';

import { ReloadNotice } from '@/components/angebote/editor/reload-notice';
import { FormBody, type FormSection } from '@/components/shared/form-body';
import { useBanner } from '@/components/ui/banner';
import { Separator } from '@/components/ui/separator';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { useHydrated } from '@/hooks/use-hydrated';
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
import type { IssueFinding } from '@/lib/invoices/issue-model';
import type { DraftAction } from '@/lib/invoices/release';
import { INVOICE_WORK_TABLES, INVOICES_CRUMB, type InvoiceDetail } from '@/lib/invoices/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { InvoiceCatalogLine } from './invoice-catalog-line';
import { INVOICE_FAILURE_MESSAGES } from './invoice-failure-messages';
import { InvoicePreviewLink, IssueFindings, IssueInvoiceButton } from './invoice-issue';
import { InvoiceLinesFields } from './invoice-lines-fields';
import { SubmitInvoiceButton } from './invoice-release';
import { termsSections } from './invoice-terms-fields';
import { InvoiceTotals } from './invoice-totals';
import { InvoiceWaitingForm } from './invoice-waiting-form';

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

/**
 * The draft's lines and terms with their totals. The totals follow every
 * keystroke through the invoice core; „Speichern“ sends the whole draft, and
 * the server computes and stores the amounts again. Another session's save
 * shows here at once while nothing is typed; with own changes it asks for a
 * reload, and a save from the older version is refused. A draft that waits
 * for release shows the same fields, none of them editable. `action` says
 * what a draft offers its caller (lib/invoices/release.ts). A change into or
 * out of a waiting draft mounts another form: an answer the draft's editor
 * still waits for, such as a catalog line, lands on nothing. An issued invoice
 * is a record (invoice-record.tsx) and never comes here.
 */
export function InvoiceEditor({
  invoice,
  action = 'issue',
  facts,
  settlement = [],
  related = [],
}: {
  invoice: InvoiceDetail;
  action?: DraftAction;
  /** Whom and what the draft bills, over its fields. */
  facts?: ReactElement;
  /** What comes off the lines' totals, right under them. */
  settlement?: readonly FormSection[];
  /** The invoices this one belongs with, last. */
  related?: readonly FormSection[];
}) {
  // The facts show the customer's and recipient's names and the work's label, which other sessions change.
  useRealtimeRouterRefresh({
    tables: ['invoices', 'clients', ...(invoice.work ? [INVOICE_WORK_TABLES[invoice.work.kind]] : [])],
  });
  // The server's HTML shows the fields before this script runs. React drops a text typed until then.
  const hydrated = useHydrated();
  // Between „Ausstellen“ and „Zur Freigabe vorlegen“ the editor stays, with what is typed in it.
  return (
    <div inert={!hydrated}>
      {action === 'release' || action === 'waiting' ? (
        <InvoiceWaitingForm
          key={invoice.id}
          invoice={invoice}
          facts={facts}
          settlement={settlement}
          related={related}
          releases={action === 'release'}
        />
      ) : (
        <InvoiceEditorForm
          key={invoice.id}
          invoice={invoice}
          facts={facts}
          settlement={settlement}
          related={related}
          submits={action === 'submit'}
        />
      )}
    </div>
  );
}

function InvoiceEditorForm({
  invoice,
  submits,
  facts,
  settlement,
  related,
}: {
  invoice: InvoiceDetail;
  /** Büro's draft while invoices need a release: it is submitted, not issued. */
  submits: boolean;
  facts: ReactElement | undefined;
  settlement: readonly FormSection[];
  related: readonly FormSection[];
}) {
  const draft = useDraftState(invoice);
  const { form, setForm } = draft;
  // Why the last save or submit was refused. The next press of either clears it.
  const [error, setError] = useState<string | null>(null);
  // What the last „Ausstellen“ found at fault; the draft stays a draft.
  const [findings, setFindings] = useState<IssueFinding[]>([]);
  const { save, errors, isPending } = useDraftSave(invoice, draft, setError);
  const positions = usePositionsSection(draft, errors, isPending);
  const typedOn = { ...invoice, version: draft.baseVersion };

  return (
    <FormBody
      record={{
        back: INVOICES_CRUMB.href,
        steps: (
          <>
            <InvoicePreviewLink invoiceId={invoice.id} />
            {submits ? (
              <SubmitInvoiceButton
                invoice={typedOn}
                unsaved={draft.dirty}
                onFindings={setFindings}
                onError={setError}
              />
            ) : (
              <IssueInvoiceButton invoice={typedOn} unsaved={draft.dirty} onFindings={setFindings} />
            )}
          </>
        ),
      }}
      state={{
        kind: 'ready',
        sections: [
          {
            fields: (
              <>
                {draft.newerElsewhere && (
                  <ReloadNotice
                    onReload={() => {
                      draft.reload();
                      setError(null);
                    }}
                  >
                    Jemand hat die Rechnung inzwischen geändert. Lade sie neu, deine Eingaben gehen dabei
                    verloren.
                  </ReloadNotice>
                )}
                <IssueFindings findings={findings} />
                {facts}
              </>
            ),
          },
          positions,
          ...settlement,
          ...termsSections({ form, onChange: setForm, errors, disabled: isPending }),
          ...related,
        ],
        onSubmit: save,
        submit: { label: 'Speichern', pending: isPending },
        error,
      }}
    />
  );
}

/** The save of the whole draft: a refused one keeps the text, marks its fields and says why. */
function useDraftSave(
  invoice: InvoiceDetail,
  draft: ReturnType<typeof useDraftState>,
  setError: (message: string | null) => void,
) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const [attempted, setAttempted] = useState(false);
  const { run, isPending } = usePendingTask();
  const parsed = parseDraftForm(draft.form);
  const save = () => {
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
  return { save, errors: attempted && !parsed.ok ? parsed.errors : {}, isPending };
}

/** „Positionen“: the lines as typed, the catalog's way to a new one, and the totals they give. */
function usePositionsSection(
  { form, setForm }: Pick<ReturnType<typeof useDraftState>, 'form' | 'setForm'>,
  errors: Record<string, string | undefined>,
  disabled: boolean,
): FormSection {
  const [nextKey, setNextKey] = useState(0);
  const amounts = liveAmounts(form);
  return {
    title: 'Positionen',
    count: form.lines.length,
    action: {
      label: 'Position hinzufügen',
      icon: Plus,
      outline: true,
      disabled,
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
          disabled={disabled}
        />
        <Separator />
        <InvoiceCatalogLine
          onAdd={(line) => setForm((current) => ({ ...current, lines: [...current.lines, line] }))}
          disabled={disabled}
        />
        <InvoiceTotals amounts={amounts} record />
      </>
    ),
  };
}

/**
 * The editor's text and the version it is based on. Another session's newer
 * version replaces the text while nothing is typed; with own changes it waits
 * for „Neu laden“. Each change takes a new attempt key: only a repeat of the
 * same press answers with the first save.
 */
function useDraftState(invoice: InvoiceDetail) {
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
