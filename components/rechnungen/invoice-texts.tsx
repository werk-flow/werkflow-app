import type { InvoiceDetail } from '@/lib/invoices/types';

/** The texts of an issued or waiting invoice as they stand on it; an empty one is left out. */
export function InvoiceTexts({ invoice }: { invoice: Pick<InvoiceDetail, 'openingText' | 'closingText'> }) {
  return (
    <dl className="space-y-3 text-sm">
      {invoice.openingText && <InvoiceText label="Einleitung" text={invoice.openingText} />}
      {invoice.closingText && <InvoiceText label="Schlusstext" text={invoice.closingText} />}
    </dl>
  );
}

function InvoiceText({ label, text }: { label: string; text: string }) {
  return (
    <div className="space-y-1">
      <dt className="text-action text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-line wrap-anywhere">{text}</dd>
    </div>
  );
}
