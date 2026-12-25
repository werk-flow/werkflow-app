'use client';

import { Link as LinkIcon, Trash2 } from 'lucide-react';

import { ListResultRow } from '@/components/shared/list-rows';
import { Button } from '@/components/ui/button';
import { RowActionsMenu, type RowActionMenuItem } from '@/components/ui/row-actions-menu';
import type { PhotoCaseListEntry } from '@/lib/photo-cases/list-page';
import { formatGermanDate } from '@/lib/utils';

/**
 * The customers of one stage. „Erinnern“ stands on a row only when it is due; the menu holds the further link before
 * that, and the deletion of a customer who became no Anfrage.
 */
export function PhotoCaseRows({
  entries,
  onFurtherLink,
  onDelete,
}: {
  entries: readonly PhotoCaseListEntry[];
  onFurtherLink: (entry: PhotoCaseListEntry) => void;
  onDelete: (entry: PhotoCaseListEntry) => void;
}) {
  return (
    <div className="divide-y">
      {entries.map((entry) => {
        const menu: RowActionMenuItem[] = [];
        if (entry.awaitsCustomer && !entry.reminderDue)
          menu.push({ label: 'Neuer Link', icon: <LinkIcon />, onSelect: () => onFurtherLink(entry) });
        if (entry.deletable)
          menu.push({
            label: 'Löschen',
            icon: <Trash2 />,
            variant: 'destructive',
            onSelect: () => onDelete(entry),
          });
        return (
          <div key={entry.id} role="group" aria-label={entry.customerName}>
            <ListResultRow
              title={entry.customerName}
              {...(entry.customerPhone && { subtitle: entry.customerPhone })}
              meta={`Angelegt am ${formatGermanDate(entry.createdAt)}`}
              actions={
                <div className="flex items-center gap-1">
                  {entry.reminderDue && (
                    <Button variant="outline" size="sm" onClick={() => onFurtherLink(entry)}>
                      Erinnern
                    </Button>
                  )}
                  {menu.length > 0 && <RowActionsMenu actions={menu} />}
                </div>
              }
            />
          </div>
        );
      })}
    </div>
  );
}
