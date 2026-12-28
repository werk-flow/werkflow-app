import { formatTaxRate } from '@/lib/document-rendering/format';
import { balanceOf } from '@/lib/invoicing/calculate';
import { formatGermanDate } from '@/lib/utils';
import type { InvoiceDetail } from './types';

/** „1 Tag“, „14 Tage“, in „in 7 Tagen“ the dative. */
export function daysText(days: number, dative: boolean): string {
  if (days === 1) return '1 Tag';
  return `${String(days)} ${dative ? 'Tagen' : 'Tage'}`;
}

type IssuedTerms = Pick<
  InvoiceDetail,
  | 'serviceStart'
  | 'serviceEnd'
  | 'paymentDueDays'
  | 'discountBasisPoints'
  | 'discountDays'
  | 'orderReference'
  | 'buyerReference'
  | 'grossCents'
>;

const inOneLine = (...parts: (string | false)[]) => parts.filter(Boolean).join(' ');

/**
 * „Leistung und Zahlung“ of an issued invoice in words. One day is stored as a period that ends on its
 * start. Every stored value shows, also one half of a pair alone; a term the invoice does not state is left out.
 * As on its PDF, only an invoice that asks for money says by when: a Storno or a credit has nothing to pay.
 */
export function issuedTerms(invoice: IssuedTerms): { label: string; value: string }[] {
  const { serviceStart, serviceEnd, paymentDueDays, discountBasisPoints, discountDays } = invoice;
  const asksForMoney = balanceOf({ paidCents: 0, dueCents: invoice.grossCents }) === 'due';
  return [
    {
      label: 'Leistung',
      value: inOneLine(
        serviceStart !== null && formatGermanDate(serviceStart),
        serviceEnd !== null && serviceEnd !== serviceStart && `bis ${formatGermanDate(serviceEnd)}`,
      ),
    },
    ...(asksForMoney
      ? [
          { label: 'Zahlungsziel', value: paymentDueDays === 0 ? 'sofort' : daysText(paymentDueDays, false) },
          {
            label: 'Skonto',
            value: inOneLine(
              discountBasisPoints !== null && formatTaxRate(discountBasisPoints),
              discountDays !== null && `in ${daysText(discountDays, true)}`,
            ),
          },
        ]
      : []),
    { label: 'Bestell-Nr.', value: invoice.orderReference },
    { label: 'Referenz', value: invoice.buyerReference },
  ].filter((term) => term.value !== '');
}
