import { MetadataFacts } from '@/components/shared/metadata-value-row';
import type { RecordGroups, RecordStep } from '@/components/shared/record-groups';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { StatusPill } from '@/components/ui/badge';
import { TextLink } from '@/components/ui/text-link';
import type { IdsBasketDetail } from '@/lib/ids/basket-schemas';
import { PURCHASE_ORDERS_CRUMB } from '@/lib/inventory/orders-crumb';
import { formatBerlinDateTime, formatGermanDate } from '@/lib/utils';
import { readySection } from './ready-section';

const NO_VALUE = '—';
const TARGET_LABEL: Record<IdsBasketDetail['target']['kind'], string> = {
  job: 'Auftrag',
  project: 'Projekt',
  location: 'Lager',
};

/** What the state's short name leaves open about the return, or null where it says all. */
function returnNote({ returnKind, returnFlagMissing }: IdsBasketDetail): string | null {
  if (returnFlagMissing) return 'Shop hat nicht gesagt, ob bestellt wurde';
  return returnKind === 'warenkorb' ? 'Noch nicht bestellt' : null;
}

/** „KW 51/2026“, a delivery date, or none. */
function deliveryLabel(header: IdsBasketDetail['header']): string | null {
  if (header.deliveryDate) return formatGermanDate(header.deliveryDate.slice(0, 10));
  if (!header.deliveryWeek) return null;
  return header.deliveryYear
    ? `KW ${header.deliveryWeek}/${header.deliveryYear}`
    : `KW ${header.deliveryWeek}`;
}

/** What the shop said about the delivery; only what it said. */
function deliveryFields(header: IdsBasketDetail['header']): { label: string; value: string }[] {
  return [
    { label: 'Liefertermin', value: deliveryLabel(header) },
    { label: 'Versandart', value: header.modeOfShipment },
    { label: 'Hinweis für den Fahrer', value: header.driverNote },
  ].flatMap(({ label, value }) => (value ? [{ label, value }] : []));
}

/** A shop's returned basket as a record, the same frame while it waits and once it is closed. */
export function BasketRecord({
  basket,
  next,
  main,
}: {
  basket: IdsBasketDetail;
  /** What the basket waits for; a closed one waits for nothing. */
  next?: RecordStep;
  main: NonNullable<RecordGroups['main']>;
}) {
  const { header, target } = basket;
  const note = returnNote(basket);
  const delivery = deliveryFields(header);
  const targetLink = <TextLink href={target.href}>{target.label}</TextLink>;
  return (
    <RecordPageFrame
      variant="standard"
      back={PURCHASE_ORDERS_CRUMB}
      number="Warenkorb"
      state={{
        kind: 'ready',
        title: `Warenkorb von ${basket.supplierName}`,
        badges: (
          <StatusPill domain="shopBasket" state={basket.returnKind}>
            {basket.returnKind === 'bestellt' ? 'Im Shop bestellt' : 'Nur Warenkorb'}
          </StatusPill>
        ),
        customer: targetLink,
        ...(note && { utility: <p className="mt-1 text-action text-muted-foreground">{note}</p> }),
        ...(next && { next }),
        main,
        facts: [
          readySection(
            'grosshaendler',
            'Großhändler',
            <p className="font-semibold">{basket.supplierName}</p>,
          ),
          readySection('ziel', TARGET_LABEL[target.kind], targetLink),
          readySection('bestellnummer', 'Bestellnummer', header.supplierOrderNumber ?? NO_VALUE),
          readySection('kommission', 'Kommission', header.kommission ?? NO_VALUE),
          readySection('empfangen', 'Empfangen', formatBerlinDateTime(basket.receivedAt)),
        ],
        ...(delivery.length > 0 && {
          side: { afterFacts: [readySection('lieferung', 'Lieferung', <MetadataFacts fields={delivery} />)] },
        }),
      }}
    />
  );
}
