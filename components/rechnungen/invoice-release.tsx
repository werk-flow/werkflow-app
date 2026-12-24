'use client';

import { FileText, Send, Stamp, Undo2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { DialogLayout } from '@/components/shared/dialog-layout';
import type { RecordStep } from '@/components/shared/record-groups';
import { RecordPage } from '@/components/shared/record-page';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { usePendingTask, useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { IssueFinding } from '@/lib/invoices/issue-model';
import { INVOICE_RETURN_NOTE_MAX_LENGTH, type InvoiceRelease } from '@/lib/invoices/release';
import { returnInvoiceToDraft, submitInvoiceForRelease } from '@/lib/invoices/release-actions';
import { INVOICES_CRUMB, type InvoiceDetail } from '@/lib/invoices/types';
import { formatBerlinDateTime } from '@/lib/utils';
import { INVOICE_FAILURE_MESSAGES } from './invoice-failure-messages';
import { invoicePreviewHref, IssueFindings, useIssueConfirmation } from './invoice-issue';
import { invoiceRegions, invoiceTables } from './invoice-record-regions';
import { InvoiceStatusBadge } from './invoice-status-badge';

const SUBMIT_FAILED = INVOICE_FAILURE_MESSAGES.submit_failed ?? '';
const RETURN_FAILED = INVOICE_FAILURE_MESSAGES.return_failed ?? '';
const NOTE_FIELD_ID = 'invoice-return-note';

/**
 * „Zur Freigabe vorlegen“, without a confirmation: an Admin returns a
 * submitted draft. The server runs the issue's checks first; a draft that
 * fails them stays a draft and `onFindings` shows why. A submitted draft is
 * read-only until an Admin releases or returns it.
 */
export function SubmitInvoiceButton({
  invoice,
  unsaved,
  onFindings,
}: {
  invoice: { id: string; version: number };
  /** The editor holds changes the draft does not have yet. */
  unsaved: boolean;
  onFindings: (findings: IssueFinding[]) => void;
}) {
  const router = useRouter();
  const { showBanner } = useBanner();
  // One key per submit of this version: a retry of a lost answer replays it, a later submit after a
  // return takes a new one.
  const [attempt, setAttempt] = useState(() => ({ key: crypto.randomUUID(), version: invoice.version }));
  const attemptKey = attempt.version === invoice.version ? attempt.key : null;
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = useServerAction(submitInvoiceForRelease);
  const submit = async () => {
    setError(null);
    onFindings([]);
    if (unsaved) {
      setError('Speichere zuerst deine Änderungen, damit die Rechnung sie enthält.');
      return;
    }
    const key = attemptKey ?? crypto.randomUUID();
    if (!attemptKey) setAttempt({ key, version: invoice.version });
    const result = await run({
      invoiceId: invoice.id,
      expectedVersion: invoice.version,
      attemptKey: key,
    }).catch(() => null);
    if (!result) {
      setError(SUBMIT_FAILED);
      return;
    }
    if (!result.success) {
      if ('findings' in result) onFindings(result.findings);
      else setError(describeFailure(result.error, INVOICE_FAILURE_MESSAGES, SUBMIT_FAILED));
      return;
    }
    setAttempt({ key: crypto.randomUUID(), version: invoice.version });
    showBanner({ variant: 'success', message: 'Die Rechnung liegt zur Freigabe vor.' });
    router.refresh();
  };
  return (
    <>
      <ErrorText>{error}</ErrorText>
      <Button type="button" variant="outline" pending={isPending} onClick={() => void submit()}>
        <Send className="size-4" />
        Zur Freigabe vorlegen
      </Button>
    </>
  );
}

/** „Zurückgeben“: the Admin turns a waiting invoice back into a draft, with an optional note for Büro. */
function ReturnInvoiceDialog({
  invoice,
  onClose,
}: {
  invoice: { id: string; version: number };
  onClose: () => void;
}) {
  const router = useRouter();
  const { showBanner } = useBanner();
  // The dialog mounts per opening: a retried press answers with the first return.
  const [attemptKey] = useState(() => crypto.randomUUID());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();
  const submit = () => {
    setError(null);
    void run(async () => {
      const result = await returnInvoiceToDraft({
        invoiceId: invoice.id,
        expectedVersion: invoice.version,
        attemptKey,
        note: note.trim(),
      }).catch(() => null);
      if (!result?.success) {
        setError(
          result ? describeFailure(result.error, INVOICE_FAILURE_MESSAGES, RETURN_FAILED) : RETURN_FAILED,
        );
        return;
      }
      showBanner({ variant: 'success', message: 'Die Rechnung ist wieder ein Entwurf.' });
      onClose();
      router.refresh();
    });
  };
  return (
    <DialogLayout
      open
      size="form"
      onOpenChange={(open) => !open && onClose()}
      title="Rechnung zurückgeben?"
      description="Die Rechnung wird wieder ein Entwurf. Das Büro bearbeitet sie und legt sie erneut vor."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: submit,
          submit: { label: 'Zurückgeben', pending: isPending },
          error,
          sections: [
            {
              fields: (
                <Field
                  density="form"
                  label="Hinweis fürs Büro"
                  htmlFor={NOTE_FIELD_ID}
                  description="Steht über dem Entwurf, bis er wieder vorgelegt wird."
                >
                  <Textarea
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    maxLength={INVOICE_RETURN_NOTE_MAX_LENGTH}
                    placeholder="z. B. Leistungszeitraum prüfen"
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

/** Why a returned invoice is a draft again. */
export function InvoiceReturnNotice({ returned }: { returned: InvoiceRelease['returned'] }) {
  if (!returned) return null;
  const by = returned.byName ? ` von ${returned.byName}` : '';
  return (
    <div className="rounded-lg border border-warning-line bg-warning-soft p-4 text-sm break-words text-warning-soft-foreground">
      {returned.releaseOff ? (
        <>
          <span className="font-medium">Wieder ein Entwurf:</span> Ein Admin hat die Freigabe ausgeschaltet,
          während die Rechnung vorlag.
        </>
      ) : (
        <>
          <span className="font-medium">Zurückgegeben{by}.</span>{' '}
          {returned.note ?? 'Bearbeite die Rechnung und lege sie erneut vor.'}
        </>
      )}
    </div>
  );
}

/**
 * An invoice that waits for the Admin's release, to read: nobody changes it until then. The Admin releases
 * it, returns it or opens its preview in the next step; Büro reads there who submitted it and when.
 */
export function InvoiceWaiting({
  invoice,
  submission,
  title,
  isAdmin,
}: {
  invoice: InvoiceDetail;
  submission: NonNullable<InvoiceRelease['submission']>;
  title: string;
  isAdmin: boolean;
}) {
  useRealtimeRouterRefresh({ tables: [...invoiceTables(invoice)] });
  // What the last „Freigeben“ found at fault; the invoice keeps waiting.
  const [findings, setFindings] = useState<IssueFinding[]>([]);
  const [open, setOpen] = useState<'release' | 'return' | null>(null);
  const confirmation = useIssueConfirmation({ invoice, onFindings: setFindings, releasing: true });
  const changeRelease = (next: boolean) => {
    confirmation.onOpenChange(next);
    setOpen(next ? 'release' : null);
  };
  const by = submission.byName ? ` von ${submission.byName}` : '';
  const submitted = `Zur Freigabe vorgelegt${by} am ${formatBerlinDateTime(submission.at)}.`;
  const next: RecordStep = isAdmin
    ? {
        title: submitted,
        detail: 'Prüfe die Rechnung und gib sie frei, oder gib sie mit einem Hinweis zurück.',
        action: { id: 'release', label: 'Freigeben', icon: Stamp, onClick: () => changeRelease(true) },
        secondary: [
          { id: 'return', label: 'Zurückgeben', icon: Undo2, onClick: () => setOpen('return') },
          {
            id: 'preview',
            label: 'Vorschau',
            icon: FileText,
            href: invoicePreviewHref(invoice.id),
            newTab: true,
          },
        ],
      }
    : {
        title: submitted,
        detail: 'Bis ein Admin sie freigibt oder zurückgibt, lässt sie sich nicht ändern.',
      };
  const { main, texts, facts, history } = invoiceRegions(invoice);
  return (
    <>
      <RecordPage
        variant="standard"
        back={INVOICES_CRUMB}
        fallback={title}
        state={{
          kind: 'ready',
          title,
          badges: <InvoiceStatusBadge status={invoice.status} submitted />,
          customer: invoice.client.name,
          feedback: <IssueFindings findings={findings} />,
          next,
          main,
          side: texts,
          facts,
          ...history,
        }}
      />
      <ConfirmActionDialog {...confirmation} open={open === 'release'} onOpenChange={changeRelease} />
      {open === 'return' && <ReturnInvoiceDialog invoice={invoice} onClose={() => setOpen(null)} />}
    </>
  );
}
