import type { ReactNode } from 'react';

import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { issuedTerms } from '@/lib/invoices/issued-terms';
import { INVOICE_WORK_TABLES, isInstalment, type InvoiceDetail } from '@/lib/invoices/types';
import { InvoiceChainRows } from './invoice-chain';
import { DeductionsContent } from './invoice-deductions';
import { InvoiceFactLink } from './invoice-fact-link';
import { InstalmentsContent } from './invoice-instalments';
import { InvoicePositions } from './invoice-positions-table';
import { hasPrepaymentSkonto, PrepaymentSkontoContent } from './invoice-prepayment-skonto';
import { InvoiceTexts } from './invoice-texts';

export function recordSection(id: string, title: string, content: ReactNode) {
  return { id, title, state: { kind: 'ready', content } as const };
}

/** What an invoice shows of others: their changes refresh its page. */
export function invoiceTables({ work }: Pick<InvoiceDetail, 'work'>) {
  return ['invoices', 'clients', ...(work ? [INVOICE_WORK_TABLES[work.kind]] : [])] as const;
}

/** Customer, Rechnungsempfänger and the work the invoice bills. */
export function invoiceParties({ client, recipient, work }: InvoiceDetail) {
  return [
    recordSection(
      'kunde',
      'Kunde',
      <InvoiceFactLink kind="customer" href={`/kunden/${client.id}`} label={client.name} />,
    ),
    recordSection(
      'empfaenger',
      'Rechnungsempfänger',
      <>
        <p className="font-semibold">{recipient.name}</p>
        {recipient.address && <p className="text-muted-foreground">{recipient.address}</p>}
      </>,
    ),
    recordSection(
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

/** What an invoice bills and says, to read: the same for an issued one and one that waits for its release. */
export function invoiceRegions(invoice: InvoiceDetail) {
  return {
    main: [
      {
        ...recordSection('positionen', 'Positionen', <InvoicePositions lines={invoice.lines} />),
        count: invoice.lines.length,
      },
      ...(hasPrepaymentSkonto(invoice)
        ? [recordSection('skonto', 'Skonto für Anzahlung', <PrepaymentSkontoContent invoice={invoice} />)]
        : []),
      ...(invoice.kind === 'schlussrechnung'
        ? [recordSection('abzuege', 'Abzüge', <DeductionsContent invoice={invoice} />)]
        : []),
      ...(isInstalment(invoice.kind)
        ? [recordSection('abschlaege', 'Anzahlungen und Abschläge', <InstalmentsContent invoice={invoice} />)]
        : []),
    ],
    texts:
      invoice.openingText || invoice.closingText
        ? { afterMain: [recordSection('texte', 'Texte', <InvoiceTexts invoice={invoice} />)] }
        : {},
    facts: [
      ...invoiceParties(invoice),
      recordSection('zahlung', 'Leistung und Zahlung', <MetadataFacts fields={issuedTerms(invoice)} />),
    ],
    history:
      invoice.chain.length > 1
        ? {
            history: [
              recordSection('verlauf', 'Storno und Korrektur', <InvoiceChainRows invoice={invoice} />),
            ],
          }
        : {},
  };
}
