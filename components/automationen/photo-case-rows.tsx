'use client';

import { Link as LinkIcon, Trash2 } from 'lucide-react';

import { ListResultRow } from '@/components/shared/list-rows';
import { Button } from '@/components/ui/button';
import { RowActionsMenu, type RowActionMenuItem } from '@/components/ui/row-actions-menu';
import { photoCaseHref, type PhotoCaseListEntry } from '@/lib/photo-cases/list-page';
import {
  furtherLinkAction,
  PHOTO_CASE_STAGE_DATE_WORDS,
  type PhotoCaseStage,
} from '@/lib/photo-cases/stages';
import { formatGermanDate } from '@/lib/utils';

/** The further link moves from the menu to the row when a reminder is due. */
export function PhotoCaseRows({
  stage,
  entries,
  onFurtherLink,
  onDelete,
}: {
  stage: PhotoCaseStage;
  entries: readonly PhotoCaseListEntry[];
  onFurtherLink: (entry: PhotoCaseListEntry) => void;
  onDelete: (entry: PhotoCaseListEntry) => void;
}) {
  return (
    <div className="divide-y">
      {entries.map((entry) => {
        const menu: RowActionMenuItem[] = [];
        const { label } = furtherLinkAction(entry);
        if (entry.awaitsCustomer && !entry.reminderDue)
          menu.push({ label, icon: <LinkIcon />, onSelect: () => onFurtherLink(entry) });
        if (entry.deletable)
          menu.push({
            label: 'Löschen',
            icon: <Trash2 />,
            variant: 'destructive',
            onSelect: () => onDelete(entry),
          });
        return (
          <div
            key={entry.id}
            role="group"
            aria-label={entry.customerName}
            // The button leaves the row with the new link, so the closing dialog gives the focus to the row.
            data-focus-key={entry.id}
            tabIndex={-1}
            className="focus-surface"
          >
            <ListResultRow
              title={entry.customerName}
              link={{ href: photoCaseHref(entry.id), prefetch: false }}
              meta={[
                entry.customerPhone,
                `${PHOTO_CASE_STAGE_DATE_WORDS[stage]} ${formatGermanDate(entry.stageDate)}`,
                entry.unsentPhotos > 0 &&
                  `${entry.unsentPhotos === 1 ? 'Ein Foto' : `${entry.unsentPhotos} Fotos`} angekommen`,
              ]
                .filter(Boolean)
                .join(' · ')}
              actions={
                <div className="flex items-center gap-1">
                  {entry.reminderDue && (
                    <Button variant="outline" size="sm" onClick={() => onFurtherLink(entry)}>
                      {label}
                    </Button>
                  )}
                  {/* The width of a lone end control, so the menus of all rows stand in one line. */}
                  {menu.length > 0 && (
                    <div className="flex min-w-11 justify-center">
                      <RowActionsMenu actions={menu} />
                    </div>
                  )}
                </div>
              }
            />
          </div>
        );
      })}
    </div>
  );
}
