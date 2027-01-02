import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultRow } from '@/components/shared/list-rows';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Marker } from '@/components/ui/marker';
import { TableRow, TableCell } from '@/components/ui/table';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import { incomingLabels, incomingRecordHref } from '@/lib/incoming-invoices/list';
import type { IncomingPage } from '@/lib/incoming-invoices/page-read';
import { formatGermanDate } from '@/lib/utils';
import { IncomingTable } from './incoming-parts';

type Invoice = IncomingPage['rows'][number];

export function DisputedInvoicesAction({ count, show }: { count: number; show: () => void }) {
  return (
    <>
      <p className="mb-3 text-sm">
        {count === 1 ? '1 Rechnung ist strittig.' : count + ' Rechnungen sind strittig.'}
      </p>
      <Button type="button" variant="outline" onClick={show}>
        Strittige anzeigen
      </Button>
    </>
  );
}

function deadline(row: Invoice, today: string) {
  const due = row.due_date && formatGermanDate(row.due_date);
  const needsReview = row.state === 'to_check' || row.state === 'disputed';
  const overdue = needsReview && row.due_date && row.due_date < today;
  const skontoUntil = row.state === 'rejected' ? null : row.skonto_until;
  const skonto = !overdue && skontoUntil && skontoUntil >= today;
  const date = overdue || row.state === 'rejected' ? due : row.deadline && formatGermanDate(row.deadline);
  const warning = overdue ? (
    <Marker name="overdue" secondary>
      Überfällig
    </Marker>
  ) : needsReview && row.skonto_missing ? (
    <Marker name="review" secondary>
      Skontofrist fehlt
    </Marker>
  ) : null;
  const label = skonto
    ? due
      ? 'Skontofrist, fällig ' + due
      : 'Skontofrist'
    : skontoUntil
      ? 'fällig, Skontofrist vorbei'
      : 'fällig';
  return {
    desktop: (
      <>
        {date ?? '–'}
        {warning ? <div>{warning}</div> : date && <p className="text-xs text-muted-foreground">{label}</p>}
      </>
    ),
    phone: (
      <>
        {date && (
          <span>
            {skonto ? 'Skonto bis' : 'fällig'} {date}
          </span>
        )}
        {warning}
      </>
    ),
  };
}

function incomingInvoiceRow(row: Invoice, today: string) {
  const amount =
    row.gross_cents === null
      ? null
      : formatScreenEuroCents(row.kind === 'credit_note' ? -row.gross_cents : row.gross_cents);
  const warnings = (
    <>
      {!row.kind && (
        <Marker name="review" secondary>
          Werte fehlen
        </Marker>
      )}
      {row.duplicates.map((other, index) => (
        <Marker key={index} name="review" secondary wrap>
          {other.invoice_number ? 'Vielleicht doppelt: ' + other.invoice_number : 'Vielleicht doppelt'}
        </Marker>
      ))}
    </>
  );
  return {
    ...row,
    href: incomingRecordHref(row.id),
    name: row.supplier_name ?? row.seller_name ?? row.document_name,
    amount,
    warnings,
    credit: row.kind === 'credit_note' ? 'Gutschrift' : null,
    when: deadline(row, today),
    pill: (
      <StatusPill domain="incomingInvoice" state={row.state}>
        {incomingLabels[row.state]}
      </StatusPill>
    ),
  };
}

export function IncomingRows({ page }: { page: IncomingPage }) {
  const router = useRouter();
  const rows = page.rows.map((row) => incomingInvoiceRow(row, page.today));
  return (
    <>
      <ListPageRows composed>
        {rows.map((row) => (
          <ListResultRow
            key={row.id}
            title={row.name}
            link={{ href: row.href }}
            status={row.pill}
            meta={
              <>
                {row.invoice_number && (
                  <span className="wrap-anywhere tabular-nums">{row.invoice_number}</span>
                )}
                {row.credit && <span>{row.credit}</span>}
                {row.when.phone}
                {row.warnings}
                {row.amount && (
                  <span className="ml-auto font-semibold whitespace-nowrap text-foreground tabular-nums">
                    {row.amount}
                  </span>
                )}
              </>
            }
          />
        ))}
      </ListPageRows>
      <IncomingTable>
        {rows.map((row) => (
          <TableRow
            key={row.id}
            rowId={row.id}
            interactive
            onClick={() => router.push(row.href)}
            {...rowIntentPrefetch(() => router.prefetch(row.href))}
          >
            <TableCell identity className="max-w-0">
              <Link
                href={row.href}
                onClick={(event) => event.stopPropagation()}
                className="block w-fit max-w-full truncate rounded-sm font-semibold focus-control"
                title={row.name}
              >
                {row.name}
              </Link>
              {row.warnings}
            </TableCell>
            <TableCell className="wrap-anywhere tabular-nums">
              {row.invoice_number ?? '–'}
              {row.credit && <p className="text-xs text-muted-foreground">{row.credit}</p>}
            </TableCell>
            <TableCell className="tabular-nums">{row.when.desktop}</TableCell>
            <TableCell>{row.pill}</TableCell>
            <TableCell numeric>{row.amount ?? '–'}</TableCell>
          </TableRow>
        ))}
      </IncomingTable>
    </>
  );
}
