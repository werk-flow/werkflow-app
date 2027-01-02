import { Suspense, use, type ReactNode } from 'react';
import { Undo2 } from 'lucide-react';
import { RegionContent, type RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import { useGroupRead } from '@/hooks/use-group-read';
import { formatScreenEuroCents as money } from '@/lib/document-rendering/format';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import { orderReversal, type ReversalTarget } from '@/lib/incoming-invoices/reversal-copy';
import type { InvoiceReversals } from '@/lib/incoming-invoices/reversal-read';
import { formatBerlin } from '@/lib/utils';
import { PaymentRow } from '../invoice-payment-row';

/** Null where the page offers no reversal. Until the last one is on screen, `saving` is its entry and locks every menu. */
export type EntryMenu = { open: (target: ReversalTarget) => void; saving: string | null } | null;
export type ReversalRead = Promise<InvoiceReversals | null> | null;
type Recorded = { id: string; recorded_at: string; recorded_by_name: string | null };
type Props = {
  title: ReactNode;
  cents?: number;
  entry: Recorded;
  reversal: (Recorded & { reason: string | null }) | null | undefined;
  note?: string | false;
  menu: EntryMenu;
  target: () => ReversalTarget;
};

/** An entry with its reversal below. The focus stays at the row when its menu goes. */
export function ReversalRow({ title, cents, entry, reversal, note, menu, target }: Props) {
  const focusKey = 'entry-' + entry.id;
  return (
    <PaymentRow
      title={title}
      amount={
        cents !== undefined && (
          <span className={reversal ? 'text-muted-foreground' : 'font-semibold'}>{money(cents)}</span>
        )
      }
      menu={
        !reversal &&
        menu && (
          <span data-focus-key={focusKey}>
            <RowActionsMenu
              disabled={menu.saving !== null}
              pending={menu.saving === entry.id}
              actions={[{ label: 'Zurücknehmen', icon: <Undo2 />, onSelect: () => menu.open(target()) }]}
            />
          </span>
        )
      }
      meta={
        <div className="wrap-anywhere" {...(reversal && { 'data-focus-key': focusKey, tabIndex: -1 })}>
          {formatBerlin(entry.recorded_at, 'date')}
          {entry.recorded_by_name && ' · erfasst von ' + entry.recorded_by_name}
          {note && <p>{note}</p>}
          {reversal && (
            <p>
              Zurückgenommen am {formatBerlin(reversal.recorded_at, 'date')}
              {reversal.recorded_by_name && ' von ' + reversal.recorded_by_name}: {reversal.reason}
            </p>
          )}
        </div>
      }
    />
  );
}

export const reversalsFailed = 'Die Zuordnungen konnten nicht geladen werden.';
export function reversalsFailure(retry: () => Promise<void>): RegionState {
  return { kind: 'failed', message: reversalsFailed, retry };
}

/** The orders the office linked by hand. */
export function OrderLinks({
  links,
  record,
  compared,
  menu,
}: {
  links: InvoiceReversals['order_links'];
  record: InvoiceRecord;
  compared: boolean;
  menu: EntryMenu;
}) {
  // Hidden while empty: most invoices name their order themselves.
  if (!links.length) return null;
  return (
    <ul className="divide-y">
      {links.map((link) => (
        <ReversalRow
          key={link.id}
          title={'Bestellung ' + (link.order_number ?? 'ohne Nummer')}
          entry={link}
          reversal={link.reversal}
          menu={menu}
          target={() => orderReversal(link, record.values?.invoice_number ?? null, compared)}
        />
      ))}
    </ul>
  );
}

type HistoryProps = { record: InvoiceRecord; read: ReversalRead; menu: EntryMenu };
function UncomparedLinks({ record, read, menu }: HistoryProps) {
  const answer = read ? use(read) : null;
  const { shown, stale } = useGroupRead(answer, record.id);
  // An approved document reports the failed read under „Erwartete Gutschrift“. An empty last read has no row to keep.
  if (!shown || (stale.stale && !shown.order_links.length))
    return record.state !== 'approved' && <RegionContent state={reversalsFailure(stale.onRetry)} />;
  // Hidden while empty: nobody linked an order by hand.
  if (!shown.order_links.length) return null;
  return (
    <StaleRegion {...stale} notice={reversalsFailed}>
      <OrderLinks links={shown.order_links} record={record} compared={false} menu={answer && menu} />
    </StaleRegion>
  );
}
/** The manual order links of a document that has no comparison to stand in. */
export function OrderLinkHistory(props: HistoryProps) {
  return (
    <Suspense fallback={null}>
      <UncomparedLinks {...props} />
    </Suspense>
  );
}
