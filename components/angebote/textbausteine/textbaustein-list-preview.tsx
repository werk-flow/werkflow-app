import { CatalogPreview } from '@/components/angebote/catalog-preview';
import { TEXT_BLOCK_KIND_LABELS, type TextBlockListEntry } from '@/lib/price-catalog/text-blocks';

/** The text block beside the table with its whole text and its line breaks. */
export function TextBlockListPreview({
  entry,
  onEdit,
  onClose,
}: {
  entry: TextBlockListEntry;
  onEdit: (entry: TextBlockListEntry) => void;
  onClose: () => void;
}) {
  return (
    <CatalogPreview
      entry={entry}
      lead={TEXT_BLOCK_KIND_LABELS[entry.kind]}
      onEdit={() => onEdit(entry)}
      onClose={onClose}
    >
      <p className="text-action whitespace-pre-line wrap-anywhere">{entry.body}</p>
    </CatalogPreview>
  );
}
