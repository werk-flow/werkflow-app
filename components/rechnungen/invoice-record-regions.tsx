import type { ReactElement } from 'react';

import { section } from '@/components/shared/record-groups';
import { isInstalment, type InvoiceDetail } from '@/lib/invoices/types';
import { InvoiceChainRows } from './invoice-chain';
import { DeductionsContent } from './invoice-deductions';
import { InvoiceFactLink } from './invoice-fact-link';
import { InstalmentsContent } from './invoice-instalments';
import { InvoicePositions } from './invoice-positions-table';
import { InvoiceTexts } from './invoice-texts';

// What an invoice says, to read: the same for an issued one and one that waits for its release.

/** Whom and what the invoice bills. */
export function billedFacts({ client, recipient, work }: InvoiceDetail) {
  return [
    section(
      'kunde',
      'Kunde',
      <InvoiceFactLink kind="customer" href={`/kunden/${client.id}`} label={client.name} />,
    ),
    section(
      'empfaenger',
      'Rechnungsempfänger',
      <>
        <p className="font-semibold">{recipient.name}</p>
        {recipient.address && <p className="text-muted-foreground">{recipient.address}</p>}
      </>,
    ),
    section(
      'abrechnen-fuer',
      'Abrechnen für',
      work ? (
        <InvoiceFactLink kind="work" href={work.href} label={work.label} />
      ) : (
        <span className="text-muted-foreground">Ohne Bezug</span>
      ),
    ),
  ];
}

/** The lines with their totals, then what comes off them. `skonto` is the Skonto für Anzahlung, if it has one. */
export function billedPositions(invoice: InvoiceDetail, skonto: ReactElement | null) {
  return [
    section('positionen', 'Positionen', <InvoicePositions lines={invoice.lines} />, {
      count: invoice.lines.length,
    }),
    ...(skonto ? [section('skonto', 'Skonto für Anzahlung', skonto)] : []),
    ...(invoice.kind === 'schlussrechnung'
      ? [section('abzuege', 'Abzüge', <DeductionsContent invoice={invoice} />)]
      : []),
    ...(isInstalment(invoice.kind)
      ? [section('abschlaege', 'Anzahlungen und Abschläge', <InstalmentsContent invoice={invoice} />)]
      : []),
  ];
}

export function billedTexts(invoice: InvoiceDetail) {
  return invoice.openingText || invoice.closingText
    ? { afterMain: [section('texte', 'Texte', <InvoiceTexts invoice={invoice} />)] }
    : {};
}

export function invoiceHistory(invoice: InvoiceDetail) {
  return invoice.chain.length > 1
    ? { history: [section('verlauf', 'Storno und Korrektur', <InvoiceChainRows invoice={invoice} />)] }
    : {};
}
