import { StatusPill } from '@/components/ui/badge';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { INVENTORY_UNITS } from '@/lib/inventory/units';
import type { LeistungListEntry, LeistungPriceVersion } from '@/lib/price-catalog/types';
import { formatGermanDate } from '@/lib/utils';

// How the list, the preview and the price dialog show the recorded prices. They only read them.

type VersionState = 'aktuell' | 'kommend' | 'frueher' | 'ersetzt';

const VERSION_LABELS: Record<VersionState, string> = {
  aktuell: 'Gilt heute',
  kommend: 'Kommt',
  frueher: 'Früher',
  ersetzt: 'Ersetzt',
};

export function unitShortLabel(entry: LeistungListEntry): string | null {
  return INVENTORY_UNITS.find((unit) => unit.code === entry.unit)?.shortLabel ?? null;
}

/** „65,00 € / Std“. */
export function pricePerUnit(cents: number, unitLabel: string | null): string {
  return `${formatEuroCents(cents)}${unitLabel ? ` / ${unitLabel}` : ''}`;
}

function currentVersion(entry: LeistungListEntry) {
  return entry.versions.find((version) => version.id === entry.currentVersionId) ?? null;
}

export function salePriceLabel(entry: LeistungListEntry): string {
  const current = currentVersion(entry);
  return current ? pricePerUnit(current.salePriceCents, unitShortLabel(entry) ?? 'Einheit prüfen') : '—';
}

/** The first day of the next price, when one is recorded. */
export function NextPrice({ entry }: { entry: LeistungListEntry }) {
  if (!entry.nextValidFrom) return null;
  return (
    <p className="text-xs text-muted-foreground tabular-nums">
      {currentVersion(entry) ? 'Neuer Preis' : 'Preis'} ab {formatGermanDate(entry.nextValidFrom)}
    </p>
  );
}

/** Today's price above the first day of the next one. */
export function SalePrice({ entry }: { entry: LeistungListEntry }) {
  return (
    <>
      <p className="tabular-nums">{salePriceLabel(entry)}</p>
      <NextPrice entry={entry} />
    </>
  );
}

export function costRateLabel(entry: LeistungListEntry): string {
  const cost = currentVersion(entry)?.costRateCents ?? null;
  return cost === null ? '—' : formatEuroCents(cost);
}

function versionState(
  entry: LeistungListEntry,
  version: LeistungPriceVersion,
  priceDate: string,
): VersionState {
  if (version.superseded) return 'ersetzt';
  if (version.id === entry.currentVersionId) return 'aktuell';
  return version.validFrom > priceDate ? 'kommend' : 'frueher';
}

export function VersionPill({
  entry,
  version,
  priceDate,
}: {
  entry: LeistungListEntry;
  version: LeistungPriceVersion;
  /** The Berlin day the list's prices were read for. */
  priceDate: string;
}) {
  const state = versionState(entry, version, priceDate);
  return (
    <StatusPill domain="priceVersion" state={state}>
      {VERSION_LABELS[state]}
    </StatusPill>
  );
}

export function ArchivedPill() {
  return (
    <StatusPill domain="archive" state="archived">
      Archiviert
    </StatusPill>
  );
}
