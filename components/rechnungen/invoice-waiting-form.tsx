'use client';

import { useState, type ReactElement } from 'react';

import type { FormSection } from '@/components/shared/form-body';
import { Section } from '@/components/shared/section';
import { draftAmountsOrNull } from '@/lib/invoices/amounts';
import { draftFormOf } from '@/lib/invoices/draft-form';
import type { IssueFinding } from '@/lib/invoices/issue-model';
import type { InvoiceDetail } from '@/lib/invoices/types';
import { InvoicePreviewLink, IssueFindings, IssueInvoiceButton } from './invoice-issue';
import { InvoiceLinesFields } from './invoice-lines-fields';
import { termsSections } from './invoice-terms-fields';
import { InvoiceTotals } from './invoice-totals';

const NO_ERRORS = {};
const unchanged = () => undefined;

/**
 * A draft that waits for the Admin's release: the draft's sections with none of their fields editable. The
 * Admin checks the preview and releases it under them; Büro only reads.
 */
export function InvoiceWaitingForm({
  invoice,
  releases,
  facts,
  settlement,
  related,
}: {
  invoice: InvoiceDetail;
  facts: ReactElement | undefined;
  /** The viewer releases it: an Admin. */
  releases: boolean;
  settlement: readonly FormSection[];
  related: readonly FormSection[];
}) {
  // What the last „Freigeben“ found at fault; the invoice keeps waiting.
  const [findings, setFindings] = useState<IssueFinding[]>([]);
  const form = draftFormOf(invoice);
  const amounts = draftAmountsOrNull(invoice.lines);
  const sections: readonly FormSection[] = [
    {
      fields: (
        <>
          <IssueFindings findings={findings} />
          {facts}
        </>
      ),
    },
    {
      title: 'Positionen',
      count: form.lines.length,
      fields: (
        <>
          <InvoiceLinesFields
            lines={form.lines}
            lineNetCents={form.lines.map((_line, index) => amounts?.lineNetCents[index] ?? null)}
            onChange={unchanged}
            errors={NO_ERRORS}
            disabled
            readOnly
          />
          <InvoiceTotals amounts={amounts} record />
        </>
      ),
    },
    ...settlement,
    ...termsSections({ form, onChange: unchanged, errors: NO_ERRORS, disabled: true }),
    ...related,
  ];
  return (
    <div data-pattern="form">
      <div data-pattern-region="fields">
        {sections.map(({ title, fields, ...heading }, index) => (
          <Section
            key={title ?? index}
            density="form"
            {...(title && { title, ...heading })}
            state={{
              kind: 'ready',
              content: <div className="grid min-w-0 grid-cols-1 gap-4 md:gap-4.5">{fields}</div>,
            }}
          />
        ))}
      </div>
      {releases && (
        <div
          data-pattern-region="actions"
          className="mt-7 flex flex-col justify-end gap-2 border-t pt-4 md:flex-row"
        >
          <InvoicePreviewLink invoiceId={invoice.id} />
          <IssueInvoiceButton invoice={invoice} unsaved={false} onFindings={setFindings} releasing />
        </div>
      )}
    </div>
  );
}
