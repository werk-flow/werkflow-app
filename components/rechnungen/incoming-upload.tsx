'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { DocumentUploadDialog } from '@/components/dokumente/document-upload-dialog';
import { isRetryableUploadRow, type DocumentUploadItem } from '@/components/dokumente/document-upload-rows';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Marker } from '@/components/ui/marker';
import { Textarea } from '@/components/ui/textarea';
import { usePendingTask } from '@/hooks/use-server-action';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import { DOCUMENT_MAX_FILE_SIZE_BYTES } from '@/lib/documents/types';
import { TextLink } from '@/components/ui/text-link';
import { incomingLabels, incomingRecordHref } from '@/lib/incoming-invoices/list';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { formatBerlinDateTime } from '@/lib/utils';
import { transferInvoice, type InvoiceUpload } from './incoming-transfer';

function DuplicateDialog({
  row,
  close,
  accept,
}: {
  row: InvoiceUpload;
  close: () => void;
  accept: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const error = reason.trim() ? undefined : 'Gib einen Grund an.';
  function submit() {
    setTouched(true);
    if (!focusFirstInvalidField({ 'duplicate-reason': error })) accept(reason.trim());
  }
  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && close()}
      size="form"
      title="Rechnung trotzdem aufnehmen?"
      description={row.file.name}
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: submit,
          submit: { label: 'Trotzdem aufnehmen', pending: false },
          error: null,
          sections: [
            {
              fields: (
                <Field
                  density="form"
                  label="Grund"
                  htmlFor="duplicate-reason"
                  required
                  error={touched ? error : undefined}
                >
                  <Textarea
                    value={reason}
                    onBlur={() => setTouched(true)}
                    onChange={(event) => setReason(event.target.value)}
                    maxLength={1000}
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

function question(row: InvoiceUpload, busy: boolean, choose: () => void) {
  return (
    <div className="mt-1 grid gap-2">
      {row.known?.map((invoice, _, matches) => (
        <Marker key={invoice.id} name="review" secondary wrap>
          Diese Rechnung gibt es schon:{' '}
          {[
            matches.length > 1
              ? invoice.invoiceNumber
              : (invoice.invoiceNumber ?? invoice.supplierName ?? formatBerlinDateTime(invoice.registeredAt)),
            invoice.grossCents !== null ? formatScreenEuroCents(invoice.grossCents) : null,
            incomingLabels[invoice.state].toLowerCase(),
            matches.length > 1 && invoice.supplierName,
            matches.length > 1 && formatBerlinDateTime(invoice.registeredAt),
          ]
            .filter(Boolean)
            .join(', ')}{' '}
          <TextLink href={incomingRecordHref(invoice.id)} target="_blank" rel="noopener noreferrer">
            Ansehen
          </TextLink>
        </Marker>
      ))}
      <div>
        <Button variant="outline" type="button" size="sm" disabled={busy} onClick={choose}>
          Trotzdem aufnehmen
        </Button>
      </div>
    </div>
  );
}

function uploadResult(rows: InvoiceUpload[]) {
  const done = rows.filter((row) => row.status === 'done').length;
  const count = rows.filter((row) => row.status === 'decision').length;
  const saved = done === 1 ? '1 Rechnung ist aufgenommen.' : done + ' Rechnungen sind aufgenommen.';
  return count
    ? saved + ' Bei ' + (count === 1 ? '1 Datei' : count + ' Dateien') + ' musst du entscheiden.'
    : saved;
}

type IncomingUploadProps = { organizationId: string; items: DocumentUploadItem[]; onClose: () => void };
export function IncomingUpload({ organizationId, items, onClose }: IncomingUploadProps) {
  const router = useRouter();
  const [rows, setRows] = useState<InvoiceUpload[]>(() =>
    items.map((item) =>
      item.file.size > DOCUMENT_MAX_FILE_SIZE_BYTES
        ? { ...item, status: 'error', failure: 'too_large', transferred: null }
        : { ...item, status: 'queued', transferred: null },
    ),
  );
  const [chosen, setChosen] = useState<InvoiceUpload | null>(null);
  const controller = useRef<AbortController | null>(null);
  const { run, isPending } = usePendingTask();
  function send(queue: InvoiceUpload[]) {
    const abort = new AbortController();
    controller.current = abort;
    void run(async () => {
      let saved = false;
      for (const row of queue) {
        if (abort.signal.aborted) break;
        const replace = (next: InvoiceUpload) =>
          setRows((current) => current.map((item) => (item.id === row.id ? next : item)));
        const progress = (value: number) => replace({ ...row, status: 'uploading', progress: value });
        progress(0);
        const result = await transferInvoice(row, organizationId, progress, abort.signal);
        replace(result);
        if (result.status === 'done') saved = true;
      }
      if (saved) router.refresh();
    });
  }
  useEffect(() => {
    if (!controller.current) send(rows.filter((row) => row.status === 'queued'));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one queue per mounted batch, including in Strict Mode
  }, []);
  function accept(reason: string) {
    if (!chosen?.known || !chosen.request) return;
    setChosen(null);
    const duplicateOf = { invoiceIds: chosen.known.map((invoice) => invoice.id), reason };
    send([{ ...chosen, request: { ...chosen.request, duplicateOf } }]);
  }
  const shown = isPending
    ? rows
    : rows.toSorted((a, b) => Number(b.status === 'decision') - Number(a.status === 'decision'));
  return (
    <>
      <DocumentUploadDialog
        open
        title="Rechnungen hochladen"
        description={isPending ? 'Die Dateien werden automatisch hochgeladen.' : uploadResult(rows)}
        rows={shown.map((row) =>
          row.status === 'decision'
            ? { ...row, decision: question(row, isPending, () => setChosen(row)) }
            : row,
        )}
        isRunning={isPending}
        onCancel={() => {
          controller.current?.abort();
          onClose();
        }}
        onClose={onClose}
        onRetry={() => send(rows.filter(isRetryableUploadRow))}
      />
      {chosen && <DuplicateDialog row={chosen} close={() => setChosen(null)} accept={accept} />}
    </>
  );
}
