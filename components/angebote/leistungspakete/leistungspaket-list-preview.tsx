'use client';

import { CatalogPreview } from '@/components/angebote/catalog-preview';
import { ArchivedPill, type ArchivableRowActions } from '@/components/shared/archivable-row';
import { Section } from '@/components/shared/section';
import type { PackageListEntry } from '@/lib/price-catalog/packages';
import { lineQuantity, SkippedLines } from './leistungspaket-lines';

/** The package beside the table with every line, from the row the list already holds. */
export function PackageListPreview({
  entry,
  actions,
  onClose,
}: {
  entry: PackageListEntry;
  actions: ArchivableRowActions<PackageListEntry>;
  onClose: () => void;
}) {
  const lines = (
    <>
      <ol className="divide-y text-action">
        {entry.lines.map((line, index) => (
          <li key={index} className="flex items-start justify-between gap-2.5 py-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="min-w-0 wrap-anywhere">{line.name}</span>
              {line.archived && <ArchivedPill />}
            </div>
            <span className="shrink-0 tabular-nums">{lineQuantity(line)}</span>
          </li>
        ))}
      </ol>
      <SkippedLines entry={entry} />
    </>
  );
  return (
    <CatalogPreview
      entry={entry}
      lead={`Fassung ${String(entry.version)}`}
      actions={actions}
      onClose={onClose}
    >
      <Section title="Inhalt" density="compact" state={{ kind: 'ready', content: lines }} />
    </CatalogPreview>
  );
}
