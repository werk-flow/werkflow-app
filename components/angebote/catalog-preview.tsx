import { Pencil, X } from 'lucide-react';
import type { ReactNode } from 'react';

import { ArchivedPill } from '@/components/shared/archivable-row';
import { ListPreview } from '@/components/shared/list-rows';
import { Button } from '@/components/ui/button';

/** A record beside the table, from the row the list already holds, with the way to its dialog. */
export function CatalogPreview({
  entry,
  lead,
  onEdit,
  onClose,
  children,
}: {
  entry: { name: string; archived: boolean };
  /** The short fact above the name. */
  lead: string;
  onEdit: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="pt-1 pb-6">
      <ListPreview
        title={entry.name}
        heading={
          <>
            <span className="min-w-0 flex-1 tabular-nums">{lead}</span>
            <Button variant="outline" size="sm" onClick={onEdit}>
              <Pencil />
              Bearbeiten
            </Button>
            <Button variant="ghost" size="icon" label="Vorschau schließen" onClick={onClose}>
              <X />
            </Button>
          </>
        }
        meta={entry.archived && <ArchivedPill />}
      >
        <div className="w-full">{children}</div>
      </ListPreview>
    </div>
  );
}
