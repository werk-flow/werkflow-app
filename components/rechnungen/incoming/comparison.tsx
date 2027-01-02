import { Fragment, Suspense, use, type ReactNode } from 'react';
import { ExternalLink, Link2 } from 'lucide-react';
import { ListResultRow } from '@/components/shared/list-rows';
import { RegionContent, Section, type RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { Marker } from '@/components/ui/marker';
import { ColumnsTableHeader, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { TextLink } from '@/components/ui/text-link';
import { useGroupRead } from '@/hooks/use-group-read';
import { useMediaQuery } from '@/hooks/use-media-query';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import {
  comparisonQuantityText,
  countedUnitLabel,
  currentComparison,
  decimalPriceText,
  describeComparison,
} from '@/lib/incoming-invoices/comparison-findings';
import type { SupplierInvoiceComparison } from '@/lib/incoming-invoices/comparison-read';
import { incomingRecordHref } from '@/lib/incoming-invoices/list';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import { tradeUnitOf } from '@/lib/inventory/trade-unit-codes';
import { ComparisonSkeleton } from './comparison-skeleton';
import {
  OrderLinks,
  reversalsFailed,
  reversalsFailure,
  type EntryMenu,
  type ReversalRead,
} from './reversal-row';

export type ComparisonRead = Promise<SupplierInvoiceComparison | null>;
type Props = {
  record: InvoiceRecord;
  read: ComparisonRead | null;
  history: ReversalRead;
  linkOrder: (() => void) | null;
  menu: EntryMenu;
};
const columns: SkeletonColumn[] = [
  { id: 'line', header: 'Position' },
  { id: 'ordered', header: 'Bestellt', numeric: true },
  { id: 'received', header: 'Geliefert', numeric: true },
  { id: 'invoiced', header: 'Berechnet', numeric: true },
  { id: 'price', header: 'Preis netto', numeric: true },
];

function ComparisonTable({ children }: { children: ReactNode }) {
  return (
    <Table className="hidden md:table" scrollLabel="Vergleich der Positionen">
      <ColumnsTableHeader columns={columns} />
      <TableBody>{children}</TableBody>
    </Table>
  );
}

type ComparedRow = ReturnType<typeof describeComparison>['rows'][number];
const title = 'Bestellung und Lieferung';

function ContributingInvoices({ links }: { links: ComparedRow['billedLinks'] }) {
  return links.map(({ prefix, id, label }) => (
    <Fragment key={id}>
      {prefix}
      <TextLink href={incomingRecordHref(id)}>{label}</TextLink>
    </Fragment>
  ));
}

function ComparisonNotes({ findings }: Pick<ComparedRow, 'findings'>) {
  return findings.map(({ code, text, review, links }) => {
    const words = (
      <span>
        {text}
        <ContributingInvoices links={links} />
      </span>
    );
    return (
      <div key={code}>
        {review ? (
          <Marker name="review" wrap secondary>
            {words}
          </Marker>
        ) : (
          <span className="text-xs text-muted-foreground">{words}</span>
        )}
      </div>
    );
  });
}

function comparisonFigures(line: ComparedRow['line']) {
  const unit = line.counted_in === 'base_unit' ? countedUnitLabel(line) : line.order_unit;
  const quantity = (value: string | null, label: string | null = unit) =>
    value === null ? null : [comparisonQuantityText(value), label].filter(Boolean).join(' ');
  const ordered = quantity(line.ordered_quantity);
  const received = quantity(line.received_quantity);
  const stated = line.stated_unit && tradeUnitOf(line.stated_unit).label;
  const billed = line.counted_in
    ? quantity(line.invoiced_quantity)
    : line.stated_quantity === '1' && stated === 'pauschal'
      ? stated
      : quantity(line.stated_quantity, stated);
  const basis = comparisonQuantityText(line.price_quantity);
  const invoicePrice =
    line.unit_price_cents === null ? null : decimalPriceText(line.unit_price_cents).replace(/ €$/, '\u00a0€');
  const orderPrice = line.order_price_cents === null ? null : formatScreenEuroCents(line.order_price_cents);
  const priceUnit = line.counted_in ? unit : stated;
  const showBasis =
    basis !== '1' ||
    (orderPrice !== null && (line.order_price_quantity !== 1 || priceUnit !== line.order_unit));
  const withBasis = (amount: string | null, per: string, label: string | null) => {
    const suffix = [per !== '1' && per, label].filter(Boolean).join(' ');
    return amount && showBasis && suffix ? amount + ' je ' + suffix : amount;
  };
  const price = withBasis(invoicePrice, basis, priceUnit);
  const orderBasis = comparisonQuantityText(String(line.order_price_quantity ?? 1));
  const prior = withBasis(orderPrice, orderBasis, line.order_unit);
  return { ordered, received, billed, price, previous: prior === price ? null : prior };
}

function ComparisonPosition({
  line,
  findings,
  wide,
  order,
  billedLinks,
}: ComparedRow & { wide: boolean; order: string | undefined }) {
  const { ordered, received, billed, price, previous } = comparisonFigures(line);
  const name = [line.line_name, order].filter(Boolean).join(' · ');
  const notes = (
    <div className="space-y-1">
      <ComparisonNotes findings={findings} />
    </div>
  );
  const total = billedLinks.length ? (
    <span className="whitespace-normal">
      {billed ?? '–'}
      <ContributingInvoices links={billedLinks} />
    </span>
  ) : (
    billed
  );
  if (!wide) {
    const meta = (
      <>
        {line.order_line_id && (
          <>
            <span>Bestellt {ordered ?? '–'}</span>
            <span>Geliefert {received ?? '–'}</span>
          </>
        )}
        <span>Berechnet {total ?? '–'}</span>
        {(price || previous) && (
          <span>
            Preis netto {price ?? '–'}
            {previous && (price ? ' statt ' : ', bestellt ')}
            {previous}
          </span>
        )}
      </>
    );
    return (
      <ListResultRow title={name} meta={meta}>
        <div className="pb-2">{notes}</div>
      </ListResultRow>
    );
  }
  return (
    <TableRow key={line.line_id}>
      <TableCell>
        <div className="font-semibold wrap-anywhere">{name}</div>
        {notes}
      </TableCell>
      <TableCell numeric>{ordered}</TableCell>
      <TableCell numeric>{received}</TableCell>
      <TableCell numeric>{total}</TableCell>
      <TableCell numeric>
        {price ?? '–'}
        {previous && <div className="text-xs text-muted-foreground">bestellt {previous}</div>}
      </TableCell>
    </TableRow>
  );
}

function orderLabels(shown: SupplierInvoiceComparison) {
  const orders = new Map<string, string>();
  for (const line of shown.lines)
    if (line.order_id) orders.set(line.order_id, line.order_number ?? 'ohne Nummer');
  const counts = new Map<string, number>();
  for (const label of orders.values()) counts.set(label, (counts.get(label) ?? 0) + 1);
  let index = 0;
  for (const [id, label] of orders) {
    if ((counts.get(label) ?? 0) < 2) continue;
    let numbered;
    do numbered = label + ' (' + ++index + ')';
    while (counts.has(numbered));
    orders.set(id, numbered);
  }
  return orders;
}

/** A failed comparison says nothing about the orders linked by hand, so they stay above it. */
function uncompared(links: ReactNode, retry: () => Promise<void>): RegionState {
  const failed: RegionState = {
    kind: 'failed',
    message: 'Der Vergleich konnte nicht geladen werden',
    retry,
  };
  if (!links) return failed;
  const content = (
    <>
      {links}
      <RegionContent state={failed} />
    </>
  );
  return { kind: 'ready', content };
}

function ComparisonSection({ record, read, history, linkOrder, menu }: Props) {
  const answer = read ? use(read) : null;
  const { shown, stale } = useGroupRead(
    currentComparison(answer, record.version),
    record.id + record.version,
  );
  const current = history ? use(history) : null;
  const entries = useGroupRead(current, record.id);
  const wide = useMediaQuery('(min-width: 48rem)');
  const manual = entries.shown ? (
    <OrderLinks links={entries.shown.order_links} record={record} compared={!!shown} menu={current && menu} />
  ) : (
    shown && <RegionContent state={reversalsFailure(entries.stale.onRetry)} />
  );
  if (!shown)
    return (
      <Section
        title={title}
        state={uncompared(entries.shown?.order_links.length ? manual : null, stale.onRetry)}
      />
    );
  const { rows, agreement, agreementLinks, noOrder, heading } = describeComparison(
    shown,
    record.values?.order_number ?? null,
    record.values?.lines.map((l) => l.order_number),
  );
  const orders = orderLabels(shown);
  const links = Array.from(orders, ([id, label]) => ({
    name: 'Bestellung ' + label + ' öffnen',
    label: orders.size > 1 ? label + ' öffnen' : 'Öffnen',
    icon: ExternalLink,
    href: '/inventar/bestellungen/' + id,
  }));
  const supplier = record.values?.supplier_id;
  const assign = { label: 'Bestellung zuordnen', icon: Link2, focusKey: 'invoice-order' };
  const actions = noOrder && supplier && linkOrder ? [...links, { ...assign, onClick: linkOrder }] : links;
  const positions = rows.map((row) => (
    <ComparisonPosition
      key={row.line.line_id}
      {...row}
      wide={wide}
      order={orders.size > 1 && row.line.order_id ? orders.get(row.line.order_id) : undefined}
    />
  ));
  const content = (
    <div className="flex flex-col gap-2.5">
      {manual}
      {noOrder && (
        <p className="text-action text-muted-foreground">
          {supplier ? noOrder : 'Ordne zuerst den Lieferanten zu. Danach kannst du eine Bestellung zuordnen.'}
        </p>
      )}
      {positions.length > 0 &&
        (wide ? <ComparisonTable>{positions}</ComparisonTable> : <div className="divide-y">{positions}</div>)}
      {agreement && (
        <Marker name="fulfilled" wrap>
          {agreement}
        </Marker>
      )}
      {agreementLinks.length > 0 && (
        <p className="text-xs text-muted-foreground">
          <ContributingInvoices links={agreementLinks} />
        </p>
      )}
    </div>
  );
  return (
    <StaleRegion {...(stale.stale ? stale : { ...entries.stale, notice: reversalsFailed })}>
      <Section
        title={title}
        {...(heading && (wide ? { count: heading } : { note: heading }))}
        {...(actions.length === 1 && actions[0] ? { action: actions[0] } : actions.length ? { actions } : {})}
        state={{ kind: 'ready', content }}
      />
    </StaleRegion>
  );
}

export function InvoiceComparison(props: Props) {
  return (
    <Suspense fallback={<ComparisonSkeleton />}>
      <ComparisonSection {...props} />
    </Suspense>
  );
}
