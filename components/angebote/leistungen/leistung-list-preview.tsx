'use client';

import { X } from 'lucide-react';

import { PreviewFact } from '@/components/angebote/preview-fact';
import { ArchivedPill } from '@/components/shared/archivable-row';
import { ListPreview } from '@/components/shared/list-rows';
import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { formatTaxRate } from '@/lib/document-rendering/format';
import { INVENTORY_UNITS } from '@/lib/inventory/units';
import { LEISTUNG_KIND_LABELS, type LeistungListEntry } from '@/lib/price-catalog/types';
import { formatGermanDate } from '@/lib/utils';
import { costRateLabel, pricePerUnit, SalePrice, unitShortLabel, VersionPill } from './leistung-prices';

/** The service beside the table, from the row the list already holds: it reads and calculates nothing. */
export function LeistungListPreview({
  entry,
  priceDate,
  onOpenPrices,
  onClose,
}: {
  entry: LeistungListEntry;
  priceDate: string;
  onOpenPrices: (entry: LeistungListEntry) => void;
  onClose: () => void;
}) {
  const unitLabel = unitShortLabel(entry);
  const history = (
    <ul className="divide-y text-action">
      {entry.versions.map((version) => (
        <li key={version.id} className="flex items-center justify-between gap-2.5 py-2 tabular-nums">
          <div className="min-w-0">
            <p>{pricePerUnit(version.salePriceCents, unitLabel)}</p>
            <p className="text-xs text-muted-foreground">ab {formatGermanDate(version.validFrom)}</p>
          </div>
          <VersionPill entry={entry} version={version} priceDate={priceDate} />
        </li>
      ))}
    </ul>
  );
  return (
    <div className="pt-1 pb-6">
      <ListPreview
        title={entry.name}
        heading={
          <>
            <span className="min-w-0 flex-1 tabular-nums">{entry.leistungNumber}</span>
            <Button variant="outline" size="sm" onClick={() => onOpenPrices(entry)}>
              Preise
            </Button>
            <Button variant="ghost" size="icon" label="Vorschau schließen" onClick={onClose}>
              <X />
            </Button>
          </>
        }
        meta={
          <>
            {LEISTUNG_KIND_LABELS[entry.kind]}
            {entry.archived && <ArchivedPill />}
          </>
        }
        facts={
          <>
            {entry.description && <p className="mb-2 whitespace-pre-line">{entry.description}</p>}
            <dl className="divide-y">
              <PreviewFact label="Verkaufspreis">
                <SalePrice entry={entry} />
              </PreviewFact>
              <PreviewFact label="Kostensatz">
                <span className="tabular-nums">{costRateLabel(entry)}</span>
              </PreviewFact>
              <PreviewFact label="Einheit">
                {INVENTORY_UNITS.find((unit) => unit.code === entry.unit)?.label ?? 'Einheit prüfen'}
              </PreviewFact>
              <PreviewFact label="MwSt.">{formatTaxRate(entry.taxRateBasisPoints)}</PreviewFact>
            </dl>
          </>
        }
      >
        <div className="w-full">
          <Section title="Preisverlauf" density="compact" state={{ kind: 'ready', content: history }} />
        </div>
      </ListPreview>
    </div>
  );
}
