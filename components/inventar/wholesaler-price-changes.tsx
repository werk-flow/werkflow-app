'use client';

import { SectionTitle } from '@/components/shared/section-title';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ListRow } from '@/components/ui/list-row';
import { formatPriceChange } from '@/lib/inventory/article-terms-format';
import type { InventoryUnitCode } from '@/lib/inventory/units';
import { formatRebatePercent, ownPriceChangesForUnits } from '@/lib/inventory/wholesaler-import-lines';
import type {
  WholesalerPriceChange,
  WholesalerPricePreview,
} from '@/lib/inventory/wholesaler-import-schemas';
import { cn, formatGermanDate } from '@/lib/utils';
import { ImportFieldPairs, RevealedImportRows } from './inventory-import-outcomes';
import { rebateFieldId } from './use-wholesaler-import';

// The wholesaler preview's own-article part (werk-flow/werkflow-planning#477):
// the office's rebate per rebate group, and each own article's price the
// delivery changes, with the old and the new price per price quantity.

/** Where the prices came from: a DATANORM delivery or an OMD fetch, in the preview's own words. */
type PriceOrigin = 'delivery' | 'omd';
const ORIGIN_WORDS: Record<PriceOrigin, { prices: string; unit: string }> = {
  delivery: {
    prices: 'die Preise der Lieferung',
    unit: 'die Einheit der Lieferung',
  },
  omd: {
    prices: 'die Preise vom Großhandel',
    unit: 'die Einheit beim Großhandel',
  },
};

function rebateDescription(group: WholesalerPricePreview['rebateGroups'][number]): string {
  if (group.officeBasisPoints !== null)
    return `Gespeichert: ${formatRebatePercent(group.officeBasisPoints)} %`;
  if (group.deliveryBasisPoints !== null) {
    return `Vorschlag laut Lieferung: ${formatRebatePercent(group.deliveryBasisPoints)} %`;
  }
  return 'Ohne Rabatt bekommt ein Artikel mit Listenpreis keinen Einkaufspreis.';
}

/** What the office types for a delivery's rebate groups. */
type Rebates = {
  texts: Readonly<Record<string, string>>;
  errors: Readonly<Record<string, string | undefined>>;
  disabled: boolean;
  onChange: (rebateGroup: string, text: string) => void;
  onCommit: () => void;
};

/** The office's rebate per rebate group of the delivered own articles; leaving a field prices them again. */
function RebateFields({
  groups,
  texts,
  errors,
  disabled,
  onChange,
  onCommit,
}: Rebates & { groups: WholesalerPricePreview['rebateGroups'] }) {
  const fields = groups.map((group, index) => (
    <Field
      density="form"
      key={group.rebateGroup}
      label={`Rabatt in % für „${group.rebateGroup}“${group.text ? ` · ${group.text}` : ''}`}
      htmlFor={rebateFieldId(index)}
      description={rebateDescription(group)}
      error={errors[rebateFieldId(index)]}
    >
      <Input
        inputMode="decimal"
        autoComplete="off"
        value={texts[group.rebateGroup] ?? ''}
        onChange={(event) => onChange(group.rebateGroup, event.target.value)}
        onBlur={onCommit}
        // The confirm sends the rebates it started with.
        disabled={disabled}
      />
    </Field>
  ));
  return <ImportFieldPairs>{fields}</ImportFieldPairs>;
}

/** „Einkaufspreis: 4,00 € je m → 457,50 € je 100 m (Listenpreis minus 25 %)“. */
function PriceChangeRow({ change }: { change: WholesalerPriceChange }) {
  const rebate =
    change.rebateBasisPoints === null
      ? ''
      : ` (Listenpreis minus ${formatRebatePercent(change.rebateBasisPoints)} %)`;
  return (
    <ListRow variant="plain" className="px-0 py-2" rowId={`wholesaler-price-${change.itemId}-${change.kind}`}>
      <p className="text-sm font-medium wrap-anywhere">{change.itemName}</p>
      <p className="text-xs text-muted-foreground">Nr. {change.articleNumber}</p>
      <p className="text-sm tabular-nums">
        {formatPriceChange(change.kind, change.old, change.new, change.itemUnit)}
        {rebate}
      </p>
    </ListRow>
  );
}

/** The rebates and the own articles' price changes of a wholesaler preview, for the office's unit choice. */
export function WholesalerPriceChanges({
  prices,
  unitMapping,
  rebates,
}: {
  prices: WholesalerPricePreview;
  unitMapping: Readonly<Record<string, InventoryUnitCode | null>>;
  /** Only a delivery names rebate groups; a price from the wholesaler's service has none. */
  rebates?: Rebates;
}) {
  const origin: PriceOrigin = rebates ? 'delivery' : 'omd';
  const { applied, otherUnit } = ownPriceChangesForUnits(prices.changes, unitMapping);
  const [first] = applied;
  return (
    <section
      aria-label="Preise eigener Artikel"
      className={cn('grid grid-cols-1 gap-4 md:gap-4.5', rebates && 'mt-3')}
    >
      <div className="space-y-1">
        <SectionTitle className="text-foreground">Preise eigener Artikel</SectionTitle>
        <p className="text-sm text-muted-foreground">
          Eigene Artikel, deren bevorzugter Lieferant dieser Großhändler ist, bekommen{' '}
          {ORIGIN_WORDS[origin].prices} als neue Preise
          {first ? ` ab ${formatGermanDate(first.validFrom)}` : ''}. Frühere Preise bleiben erhalten.
        </p>
      </div>
      {rebates && prices.rebateGroups.length > 0 && (
        <RebateFields groups={prices.rebateGroups} {...rebates} />
      )}
      {applied.length === 0 ? (
        <EmptyState
          size="compact"
          title="Kein Preis eines eigenen Artikels ändert sich."
          reason="Die neue Preisliste betrifft keinen Artikel aus deinem Inventar."
          done
        />
      ) : (
        <RevealedImportRows
          rows={applied}
          rowKey={(change) => `${change.itemId}:${change.kind}`}
          renderRow={(change) => <PriceChangeRow change={change} />}
        />
      )}
      {otherUnit.length > 0 && (
        <p className="text-sm text-warning-text">
          {otherUnit.length === 1
            ? `1 Preis wird nicht übernommen, weil ${ORIGIN_WORDS[origin].unit} nicht die Einheit des Artikels ist.`
            : `${otherUnit.length} Preise werden nicht übernommen, weil ${ORIGIN_WORDS[origin].unit} nicht die Einheit des Artikels ist.`}
        </p>
      )}
    </section>
  );
}
