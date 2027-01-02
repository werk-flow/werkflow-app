'use client';

import { Euro, Undo2 } from 'lucide-react';
import { use, useState, type ReactElement } from 'react';
import { Marker } from '@/components/ui/marker';
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import { ReversePaymentDialog, entryTitles } from './reverse-payment-dialog';
import { PaymentRow } from './invoice-payment-row';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { RecordNextStep } from '@/components/shared/record-groups';
import { Section } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';
import { formatScreenEuroCents as money, formatTaxRate } from '@/lib/document-rendering/format';
import type { InvoiceDeliveryState } from '@/lib/invoices/delivery-defaults';
import type { InvoicePayments } from '@/lib/invoices/invoice-payment-history';
import { issuedTerms } from '@/lib/invoices/issued-terms';
import type { CustomerOpenItem } from '@/lib/invoices/open-items';
import type { InvoiceDetail } from '@/lib/invoices/types';
import { formatGermanDate } from '@/lib/utils';
import { sentInvoice } from './invoice-delivery';
import { paymentTitle } from './open-item-payment';

type Read = { invoice: InvoiceDetail; payments: Promise<InvoicePayments | null> };
type Props = Read & { onPayment: (item: CustomerOpenItem) => void };
function paymentAction({ invoice, onPayment }: Props, data: InvoicePayments | null) {
  if (!data || invoice.cancels || invoice.status === 'entwurf' || !(data.openCents || data.creditCents))
    return;
  const { dueDate, daysOverdue, agreedSkonto, owedCents, reducibleCents, openCents, creditCents } = data;
  const item: CustomerOpenItem = {
    id: invoice.id,
    number: invoice.invoiceNumber,
    customerName: invoice.client.name,
    recipientName: invoice.client.id === invoice.recipient.id ? null : invoice.recipient.name,
    kind: invoice.kind,
    status: invoice.status,
    dueDate,
    daysOverdue,
    agreedSkonto,
    owedCents,
    reducibleCents,
    skontoCents: data.skontoCents,
    openCents,
    creditCents,
    deadline: owedCents > 0 && openCents > 0 ? dueDate : null,
    phone: null,
    setOffInvoiceCount: 0,
    expectedCreditCents: 0,
  };
  return {
    id: 'payment',
    focusKey: 'invoice-payment',
    label: paymentTitle(item),
    icon: Euro,
    onClick: () => onPayment(item),
  };
}

function paymentDetail({ creditCents, owedCents, daysOverdue, dueDate }: InvoicePayments) {
  if (creditCents) return owedCents > 0 ? 'Der Kunde hat mehr gezahlt, als die Rechnung fordert.' : null;
  if (!dueDate || owedCents <= 0) return null;
  const due = formatGermanDate(dueDate);
  if (!daysOverdue) return 'Fällig am ' + due + '.';
  return (
    <Marker name="overdue" wrap>
      Seit {daysOverdue === 1 ? '1 Tag' : daysOverdue + ' Tagen'} überfällig, fällig war der {due}.
    </Marker>
  );
}

export function PaymentStep(props: Props) {
  const data = use(props.payments);
  const action = paymentAction(props, data);
  if (!data || !action) return null;
  return (
    <RecordNextStep
      step={{
        title: data.creditCents
          ? money(data.creditCents) + ' Guthaben'
          : 'Noch ' + money(data.openCents) + ' offen',
        detail: paymentDetail(data),
        action,
      }}
    />
  );
}

export function PaymentFacts({ invoice, payments }: Read) {
  const data = use(payments);
  const { shown, stale } = useGroupRead(data, invoice.id);
  const fields = issuedTerms(invoice).filter((field) => field.label !== 'Skonto' || !shown?.agreedSkonto);
  return (
    <>
      <Section
        density="fact"
        title="Leistung und Zahlung"
        state={{ kind: 'ready', content: <MetadataFacts fields={fields} /> }}
      />
      {shown && (
        <Section
          density="fact"
          title="Betrag"
          state={{
            kind: 'ready',
            content: (
              <StaleRegion stale={stale.stale} onRetry={stale.onRetry} notice={null}>
                <MetadataFacts fields={balanceFields(invoice.grossCents, shown)} />
              </StaleRegion>
            ),
          }}
        />
      )}
    </>
  );
}

function balanceFields(gross: number, data: InvoicePayments) {
  const terms = data.agreedSkonto;
  const amount = (label: string, value: number) => ({ label, value: money(value) });
  return [
    amount('Brutto', gross),
    amount('Bezahlt', data.paidCents),
    ...(data.refundedCents ? [amount('Erstattet', data.refundedCents)] : []),
    ...(data.skontoCents ? [amount('Skonto abgezogen', data.skontoCents)] : []),
    ...(data.reductionCents ? [amount('Nachlass', data.reductionCents)] : []),
    amount('Offen', data.openCents),
    ...(data.creditCents ? [amount('Guthaben', data.creditCents)] : []),
    ...(data.owedCents > 0 && data.dueDate
      ? [{ label: 'Fällig am', value: formatGermanDate(data.dueDate) }]
      : []),
    ...(terms
      ? [
          {
            label: 'Skonto',
            value:
              (terms.basisPoints === null ? '' : formatTaxRate(terms.basisPoints) + ' ') +
              'bis ' +
              formatGermanDate(terms.until),
          },
        ]
      : []),
  ];
}

type Entry = InvoicePayments['entries'][number];
function author(name: string | null) {
  return name ? ' von ' + name : '';
}
function renderPayment(entry: Entry, reverse: (() => void) | null) {
  const undo = entry.reversal;
  return (
    <PaymentRow
      key={entry.id}
      title={entryTitles[entry.kind]}
      menu={
        !undo &&
        reverse && (
          <RowActionsMenu actions={[{ label: 'Zurücknehmen', icon: <Undo2 />, onSelect: reverse }]} />
        )
      }
      amount={
        <span className={undo ? 'text-muted-foreground' : 'font-semibold'}>{money(entry.amountCents)}</span>
      }
      meta={
        <div className="wrap-anywhere">
          <p>
            {formatGermanDate(entry.day)}
            {entry.author && ' · erfasst' + author(entry.author)}
            {entry.note && ' · ' + entry.note}
          </p>
          {undo && (
            <p>
              Zurückgenommen am {formatGermanDate(undo.day)}
              {author(undo.author)}: {undo.note}
            </p>
          )}
        </div>
      }
    />
  );
}

export function PaymentSection(props: Props & { deliveries: Promise<InvoiceDeliveryState> | null }) {
  const data = use(props.payments);
  const delivery = props.deliveries ? use(props.deliveries) : null;
  const [selected, select] = useState<Entry | null>(null);
  const { shown, stale } = useGroupRead(data, props.invoice.id);
  const action =
    props.invoice.original?.filed && delivery && sentInvoice(delivery.list)
      ? undefined
      : paymentAction(props, data);
  return (
    <>
      <PaymentHistory shown={shown} stale={stale} action={action} select={data ? select : null} />
      {selected && shown && (
        <ReversePaymentDialog
          invoice={props.invoice}
          entry={selected}
          balance={shown}
          onClose={() => select(null)}
        />
      )}
    </>
  );
}

export function PaymentHistory({
  shown,
  stale,
  action,
  select,
  offsets,
  creditNote,
}: {
  shown: InvoicePayments | null;
  stale: ReturnType<typeof useGroupRead>['stale'];
  action?: ReturnType<typeof paymentAction>;
  select: ((entry: Entry) => void) | null;
  offsets?: ReactElement[];
  creditNote?: boolean;
}) {
  if (!shown)
    return (
      <Section
        title="Zahlungen"
        state={{ kind: 'failed', message: 'Zahlungen konnten nicht geladen werden' }}
      />
    );
  const entries = shown.entries;
  const count = entries.length + (offsets?.length ?? 0);
  return (
    <StaleRegion stale={stale.stale} onRetry={stale.onRetry}>
      <Section
        title="Zahlungen"
        count={count}
        actions={action ? [{ ...action, outline: true }] : undefined}
        state={
          count
            ? {
                kind: 'ready',
                content: (
                  <ul className="divide-y">
                    {offsets}
                    {entries.map((entry) => renderPayment(entry, select ? () => select(entry) : null))}
                  </ul>
                ),
              }
            : {
                kind: 'empty',
                empty: {
                  title: creditNote ? 'Noch nichts verrechnet oder erstattet' : 'Noch keine Zahlung',
                  reason: creditNote
                    ? 'Hier steht, wofür ihr die Gutschrift genutzt habt.'
                    : offsets
                      ? 'Hier steht, was ihr an den Lieferanten gezahlt habt.'
                      : 'Hier steht, was der Kunde gezahlt hat.',
                  done: true,
                },
              }
        }
      />
    </StaleRegion>
  );
}
