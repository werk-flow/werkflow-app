'use client';

import { useState, type ComponentProps } from 'react';

import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { INVOICES_CRUMB } from '@/lib/invoices/types';
import { InvoiceEditor } from './invoice-editor';

type Draft = Omit<ComponentProps<typeof InvoiceEditor>, 'stale'>;

/**
 * A draft with its fields. Null when the page's read failed: a draft that is open keeps its last read and
 * what is typed in it, and offers the retry.
 */
export function InvoiceDraft({ draft }: { draft: Draft | null }) {
  const [read, setRead] = useState(draft);
  if (draft && draft !== read) setRead(draft);
  const shown = draft ?? read;
  if (!shown)
    return (
      <RecordPageFrame
        variant="standard"
        back={INVOICES_CRUMB}
        fallback="Rechnung"
        state={{ kind: 'failed', message: 'Die Rechnung konnte nicht geladen werden' }}
      />
    );
  return (
    <InvoiceEditor
      key={shown.invoice.id}
      invoice={shown.invoice}
      returned={shown.returned}
      submits={shown.submits}
      title={shown.title}
      stale={draft === null}
    />
  );
}
