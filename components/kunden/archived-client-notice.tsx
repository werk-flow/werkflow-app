import { ArchiveRestore } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { formatBerlinDateTime } from '@/lib/utils';

/** An archived customer says so above its details and offers to restore it. */
export function ArchivedClientNotice({
  archivedAt,
  isRestoring,
  onRestore,
}: {
  archivedAt: string;
  isRestoring: boolean;
  onRestore: () => void;
}) {
  return (
    <div
      role="status"
      className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-panel p-4"
    >
      <p className="text-action text-muted-foreground">
        Archiviert am {formatBerlinDateTime(archivedAt)}. Der Kunde fehlt in der Kundenliste und in der
        Kundenauswahl für neue Arbeit. Seine Aufträge und sein Verlauf bleiben erhalten.
      </p>
      <Button variant="outline" size="sm" pending={isRestoring} onClick={onRestore}>
        <ArchiveRestore className="size-4" />
        Wiederherstellen
      </Button>
    </div>
  );
}
