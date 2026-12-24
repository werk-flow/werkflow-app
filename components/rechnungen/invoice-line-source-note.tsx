import { StatusPill } from '@/components/ui/badge';
import { type DraftLineSource, lineSourceLabel } from '@/lib/invoices/line-sources';

/** Under a line from the catalog or a billing step: where it came from, and whether that entry is archived now. */
export function InvoiceLineSourceNote({ source }: { source: DraftLineSource }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <span className="min-w-0 break-words">Aus {lineSourceLabel(source)}</span>
      {source.archived && (
        <StatusPill domain="invoiceSource" state="archived">
          Archiviert
        </StatusPill>
      )}
    </p>
  );
}
