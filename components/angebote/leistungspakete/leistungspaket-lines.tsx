import { Marker } from '@/components/ui/marker';
import { quantityInput } from '@/lib/invoices/draft-form';
import { INVENTORY_UNITS } from '@/lib/inventory/units';
import type { PackageLine, PackageListEntry } from '@/lib/price-catalog/packages';

// A quantity stays with its unit, and a separator with the line before it.
const NBSP = '\u00a0';

/** „0,5 Std“ */
export function lineQuantity(line: PackageLine): string {
  const unit = INVENTORY_UNITS.find((candidate) => candidate.code === line.unit)?.shortLabel ?? '';
  return [quantityInput(line.quantity), unit].filter(Boolean).join(NBSP);
}

/** How many lines name an archived article or Leistung, which an insert leaves out. */
export function SkippedLines({ entry }: { entry: PackageListEntry }) {
  const archived = entry.lines.filter((line) => line.archived).length;
  if (archived === 0) return null;
  return (
    <div className="mt-1 flex">
      <Marker name="review" secondary wrap>
        {archived === 1
          ? '1 Zeile ist archiviert und wird beim Einfügen ausgelassen.'
          : `${String(archived)} Zeilen sind archiviert und werden beim Einfügen ausgelassen.`}
      </Marker>
    </div>
  );
}

/** The lines in their order, as far as two lines of text show them. */
export function PackageLineSummary({ entry }: { entry: PackageListEntry }) {
  return (
    <>
      <p className="line-clamp-2 text-muted-foreground wrap-anywhere">
        {entry.lines.map((line) => `${lineQuantity(line)} ${line.name}`).join(`${NBSP}· `)}
      </p>
      <SkippedLines entry={entry} />
    </>
  );
}
