'use client';

import { Send, Undo2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { useKeptRecord, useKeptRecordGuard } from '@/components/shared/kept-record';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { useHydrated } from '@/hooks/use-hydrated';
import { usePendingTask, useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { IssueFinding } from '@/lib/invoices/issue-model';
import { INVOICE_RETURN_NOTE_MAX_LENGTH, type InvoiceRelease } from '@/lib/invoices/release';
import { returnInvoiceToDraft, submitInvoiceForRelease } from '@/lib/invoices/release-actions';
import { formatBerlinDateTime } from '@/lib/utils';
import { INVOICE_FAILURE_MESSAGES } from './invoice-failure-messages';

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
  onError,
}: {
  invoice: { id: string; version: number };
  /** The editor holds changes the draft does not have yet. */
  unsaved: boolean;
  onFindings: (findings: IssueFinding[]) => void;
  /** Why the last submit was refused, for the form's answer above its buttons. Null when a new one starts. */
  onError: (message: string | null) => void;
}) {
  const router = useRouter();
  const { showBanner } = useBanner();
  // One key per submit of this version: a retry of a lost answer replays it, a later submit after a
  // return takes a new one.
  const [attempt, setAttempt] = useState(() => ({ key: crypto.randomUUID(), version: invoice.version }));
  const attemptKey = attempt.version === invoice.version ? attempt.key : null;
  const { run, isPending } = useServerAction(submitInvoiceForRelease);
  const submit = async () => {
    onError(null);
    onFindings([]);
    if (unsaved) {
      onError('Speichere zuerst deine Änderungen, damit die Rechnung sie enthält.');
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
      onError(SUBMIT_FAILED);
      return;
    }
    if (!result.success) {
      if ('findings' in result) onFindings(result.findings);
      else onError(describeFailure(result.error, INVOICE_FAILURE_MESSAGES, SUBMIT_FAILED));
      return;
    }
    setAttempt({ key: crypto.randomUUID(), version: invoice.version });
    showBanner({ variant: 'success', message: 'Die Rechnung liegt zur Freigabe vor.' });
    router.refresh();
  };
  return (
    <Button type="button" variant="outline" pending={isPending} onClick={() => void submit()}>
      <Send className="size-4" />
      Zur Freigabe vorlegen
    </Button>
  );
}

/** „Zurückgeben“: the Admin turns a waiting invoice back into a draft, with an optional note for Büro. */
export function ReturnInvoiceButton({ invoice }: { invoice: { id: string; version: number } }) {
  const [open, setOpen] = useState(false);
  // The server's HTML shows the button before its handler is there. On old data it waits for the retry.
  const hydrated = useHydrated();
  const kept = useKeptRecord();
  const disabled = !hydrated || kept?.stale;
  return (
    <>
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => setOpen(true)}>
        <Undo2 className="size-4" />
        Zurückgeben
      </Button>
      {open && <ReturnInvoiceDialog invoice={invoice} onClose={() => setOpen(false)} />}
    </>
  );
}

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
  // The version the Admin opened the dialog on: the note never goes to an invoice changed since, which refuses it.
  const [expectedVersion] = useState(invoice.version);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  // An earlier press returned the invoice with another note. The refresh waits for the dialog to close:
  // the returned draft offers no „Zurückgeben“, so it would take the dialog and its message away.
  const [returnedOtherwise, setReturnedOtherwise] = useState(false);
  const { run, isPending } = usePendingTask();
  const submit = () => {
    setError(null);
    void run(async () => {
      const result = await returnInvoiceToDraft({
        invoiceId: invoice.id,
        expectedVersion,
        attemptKey,
        note: note.trim(),
      }).catch(() => null);
      if (!result?.success) {
        setError(
          result ? describeFailure(result.error, INVOICE_FAILURE_MESSAGES, RETURN_FAILED) : RETURN_FAILED,
        );
        if (result?.error === 'attempt_changed') setReturnedOtherwise(true);
        return;
      }
      showBanner({ variant: 'success', message: 'Die Rechnung ist wieder ein Entwurf.' });
      onClose();
      router.refresh();
    });
  };
  const guard = useKeptRecordGuard(submit);
  const dismiss = () => {
    onClose();
    if (returnedOtherwise) router.refresh();
  };
  return (
    <DialogLayout
      open
      size="form"
      onOpenChange={(open) => !open && dismiss()}
      title="Rechnung zurückgeben?"
      description="Die Rechnung wird wieder ein Entwurf. Das Büro bearbeitet sie und legt sie erneut vor."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: guard.onWrite,
          feedback: guard.feedback,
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

/** Who submitted a waiting invoice and when, or why a returned one is a draft again. */
export function InvoiceReleaseNotice({ release, isAdmin }: { release: InvoiceRelease; isAdmin: boolean }) {
  if (release.submission) {
    const by = release.submission.byName ? ` von ${release.submission.byName}` : '';
    return (
      <div className="rounded-lg border bg-card p-4 text-sm break-words">
        <span className="font-medium">Zur Freigabe vorgelegt{by}</span> am{' '}
        {formatBerlinDateTime(release.submission.at)}.{' '}
        {isAdmin
          ? 'Prüfe die Rechnung und gib sie frei, oder gib sie mit einem Hinweis zurück.'
          : 'Bis ein Admin sie freigibt oder zurückgibt, lässt sie sich nicht ändern.'}
      </div>
    );
  }
  if (!release.returned) return null;
  const by = release.returned.byName ? ` von ${release.returned.byName}` : '';
  return (
    <div className="rounded-lg bg-warning-soft p-4 text-sm break-words text-warning-soft-foreground">
      {release.returned.releaseOff ? (
        <>
          <span className="font-medium">Wieder ein Entwurf:</span> Ein Admin hat die Freigabe ausgeschaltet,
          während die Rechnung vorlag.
        </>
      ) : (
        <>
          <span className="font-medium">Zurückgegeben{by}.</span>{' '}
          {release.returned.note ?? 'Bearbeite die Rechnung und lege sie erneut vor.'}
        </>
      )}
    </div>
  );
}
