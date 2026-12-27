'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ReactElement, ReactNode } from 'react';

import { ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultRow } from '@/components/shared/list-rows';
import { Button } from '@/components/ui/button';
import { TableActionsCell } from '@/components/ui/row-actions';
import { paymentTitle } from './open-item-payment';
import { Marker } from '@/components/ui/marker';
import { TableCell, TableRow } from '@/components/ui/table';
import { TextLink } from '@/components/ui/text-link';
import { contactTelHref } from '@/lib/clients/contact-phone';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import type { CustomerOpenItem, OpenItem, OpenItemPage, SupplierOpenItem } from '@/lib/invoices/open-items';
import { INVOICE_KIND_LABELS, INVOICE_STATUS_LABELS, billsWorkChain } from '@/lib/invoices/types';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { formatGermanDate } from '@/lib/utils';
import { OpenItemTable } from './open-items-parts';

type Open = (item: OpenItem) => void;

/** What both the table row and the phone row say about one item, in words. */
type Row = {
  item: OpenItem;
  id: string;
  name: string;
  recipient: string | null;
  number: string;
  /** What the document is, unless it is a plain invoice. */
  kind: string | null;
  /** „-321,30 €“ for a credit. */
  amount: string;
  /** The whole amount, once a part is paid. */
  whole: string | null;
  credit: boolean;
  /** The day of „Frist“: an overdue item shows the due day it is counted from. */
  day: string | null;
  /** `day` is the last day for Skonto, not the due day. */
  skonto: boolean;
  /** The due day behind the Skonto day. A supplier's invoice need not state one. */
  dueAfterSkonto: string | null;
  overdue: string | null;
  expectedCredit: string | null;
  phone: string | null;
  /** Null while no page shows the document. */
  href: string | null;
};

function openItemRowOf(item: OpenItem): Row {
  const customer = 'customerName' in item;
  const overdue = item.daysOverdue > 0 && item.openCents > 0;
  const skonto = !overdue && item.deadline !== null && item.deadline !== item.dueDate;
  const day = overdue ? item.dueDate : item.deadline;
  return {
    item,
    id: item.id,
    name: customer ? item.customerName : (item.supplierName ?? 'Unbekannter Lieferant'),
    recipient: customer && item.recipientName ? `Rechnung an ${item.recipientName}` : null,
    number: item.number ?? 'Ohne Nummer',
    kind: customer ? customerKind(item) : supplierKind(item),
    amount: formatScreenEuroCents(item.creditCents > 0 ? -item.creditCents : item.openCents),
    whole:
      item.openCents > 0 && item.openCents < item.owedCents ? formatScreenEuroCents(item.owedCents) : null,
    credit: item.creditCents > 0,
    day: day && formatGermanDate(day),
    skonto,
    dueAfterSkonto: skonto && item.dueDate ? formatGermanDate(item.dueDate) : null,
    overdue: overdue ? `${item.daysOverdue} ${item.daysOverdue === 1 ? 'Tag' : 'Tage'} überfällig` : null,
    expectedCredit:
      item.expectedCreditCents > 0
        ? `Gutschrift über ${formatScreenEuroCents(item.expectedCreditCents)} erwartet`
        : null,
    phone: customer && overdue ? item.phone : null,
    href: customer ? `/rechnungen/${item.id}` : null,
  };
}

function customerKind({ status, kind }: CustomerOpenItem): string | null {
  if (status === 'storniert') return INVOICE_STATUS_LABELS.storniert;
  return billsWorkChain(kind) ? INVOICE_KIND_LABELS[kind] : null;
}

function supplierKind({ status, kind }: SupplierOpenItem): string | null {
  if (status === 'rejected') return 'Abgelehnt';
  return kind === 'credit_note' ? 'Gutschrift' : null;
}

/** An overdue customer is called: the number stands below the name, as a link where it reads as one number. */
function Phone({ phone }: { phone: string }) {
  const href = contactTelHref(phone);
  return (
    <p className="truncate text-xs text-muted-foreground tabular-nums">
      {href ? (
        <TextLink href={href} onClick={(event) => event.stopPropagation()}>
          {phone}
        </TextLink>
      ) : (
        phone
      )}
    </p>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

function deadlineWords({ skonto, dueAfterSkonto }: Row): string {
  if (!skonto) return 'fällig';
  return dueAfterSkonto ? `Skontofrist, fällig ${dueAfterSkonto}` : 'Skontofrist';
}

function Deadline({ row }: { row: Row }) {
  if (row.credit) return <span className="text-muted-foreground">Guthaben</span>;
  if (!row.day) return '–';
  return (
    <>
      <p>{row.day}</p>
      {row.overdue ? (
        <Marker name="overdue" secondary>
          {row.overdue}
        </Marker>
      ) : (
        <Note>{deadlineWords(row)}</Note>
      )}
    </>
  );
}

function OpenItemTableRow({ row, side, onOpen }: { row: Row; side: OpenItemPage['side']; onOpen: Open }) {
  const router = useRouter();
  const { href } = row;
  const cells = (
    <>
      <TableCell identity className="max-w-0">
        {href ? (
          // A real link inside the clickable row for keyboard users and middle-click.
          <Link
            href={href}
            title={row.name}
            aria-label={openLabel(row)}
            onClick={(event) => event.stopPropagation()}
            className="block w-fit max-w-full truncate rounded-sm font-semibold focus-control"
          >
            {row.name}
          </Link>
        ) : (
          <p className="truncate font-semibold" title={row.name}>
            {row.name}
          </p>
        )}
        {row.recipient && (
          <p className="truncate text-xs text-muted-foreground" title={row.recipient}>
            {row.recipient}
          </p>
        )}
        {row.phone && <Phone phone={row.phone} />}
        {row.expectedCredit && (
          <Marker name="review" secondary wrap>
            {row.expectedCredit}
          </Marker>
        )}
      </TableCell>
      <TableCell className="wrap-anywhere tabular-nums">
        {row.number}
        {row.kind && <Note>{row.kind}</Note>}
      </TableCell>
      <TableCell className="tabular-nums">
        <Deadline row={row} />
      </TableCell>
      <TableCell numeric>
        {row.amount}
        {row.whole && <Note>von {row.whole}</Note>}
      </TableCell>
      <TableActionsCell className="text-right">
        {row.item.setOffInvoiceCount === 0 && (
          <Button size="sm" variant="outline" onClick={() => onOpen(row.item)}>
            {paymentTitle(row.item)}
          </Button>
        )}
      </TableActionsCell>
    </>
  );
  return (
    <TableRow
      rowId={row.id}
      interactive={side === 'customer'}
      onClick={href ? () => router.push(href) : undefined}
      {...(href && rowIntentPrefetch(() => router.prefetch(href)))}
    >
      {cells}
    </TableRow>
  );
}

function openLabel(row: Row): string {
  return `Rechnung öffnen: ${[row.name, row.recipient, row.number, row.kind].filter(Boolean).join(', ')}`;
}

function phoneDeadline(row: Row): string | null {
  if (row.credit) return 'Guthaben';
  return row.day && `${row.skonto ? 'Skonto bis' : 'fällig'} ${row.day}`;
}

function OpenItemPhoneRow({ row }: { row: Row }) {
  const facts = [
    row.number,
    row.kind,
    phoneDeadline(row),
    row.dueAfterSkonto && `fällig ${row.dueAfterSkonto}`,
    row.whole && `Rechnung über ${row.whole}`,
  ];
  return (
    <ListResultRow
      title={row.name}
      {...(row.href && { link: { href: row.href, title: row.name, 'aria-label': openLabel(row) } })}
      status={<span className="text-sm font-semibold whitespace-nowrap tabular-nums">{row.amount}</span>}
      {...(row.recipient && { subtitle: row.recipient })}
      meta={
        <>
          {facts.map(
            (fact) =>
              fact && (
                <span key={fact} className="wrap-anywhere tabular-nums">
                  {fact}
                </span>
              ),
          )}
          {row.overdue && (
            <Marker name="overdue" secondary>
              {row.overdue}
            </Marker>
          )}
          {row.expectedCredit && (
            <Marker name="review" secondary wrap>
              {row.expectedCredit}
            </Marker>
          )}
        </>
      }
    />
  );
}

/** A customer's row opens its invoice. A supplier's row opens nothing: no page shows a supplier's invoice yet. */
export function OpenItemRows({ page, onOpen }: { page: OpenItemPage; onOpen: Open }): ReactElement {
  const rows = page.items.map(openItemRowOf);
  return (
    <>
      <ListPageRows composed>
        {rows.map((row) => (
          <OpenItemPhoneRow key={row.id} row={row} />
        ))}
      </ListPageRows>
      <OpenItemTable side={page.side}>
        {rows.map((row) => (
          <OpenItemTableRow key={row.id} row={row} side={page.side} onOpen={onOpen} />
        ))}
      </OpenItemTable>
    </>
  );
}
