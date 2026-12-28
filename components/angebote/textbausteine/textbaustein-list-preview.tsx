import type { ArchivableRowActions } from '@/components/shared/archivable-row';
import { CatalogPreview } from '@/components/angebote/catalog-preview';
import { TEXT_BLOCK_KIND_LABELS, type TextBlockListEntry } from '@/lib/price-catalog/text-blocks';

/** The text block beside the table with its whole text and its line breaks. */
export function TextBlockListPreview({
  entry,
  actions,
  onClose,
}: {
  entry: TextBlockListEntry;
  actions: ArchivableRowActions<TextBlockListEntry>;
  onClose: () => void;
}) {
  return (
    <CatalogPreview
      entry={entry}
      lead={TEXT_BLOCK_KIND_LABELS[entry.kind]}
      actions={actions}
      onClose={onClose}
    >
      <p className="text-action whitespace-pre-line wrap-anywhere">{entry.body}</p>
    </CatalogPreview>
  );
}
