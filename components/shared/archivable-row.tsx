'use client';

import { Archive, ArchiveRestore, Pencil } from 'lucide-react';

import { InlinePending } from '@/components/ui/inline-pending';
import { PlainButton } from '@/components/ui/plain-button';
import { RowActionsMenu, type RowActionMenuItem } from '@/components/ui/row-actions-menu';

// The row parts of a catalog list whose records are edited in a dialog and
// archived, never deleted: Leistungspakete and Textbausteine.

/** The row's menu with its pending marker: „Bearbeiten“, and „Archivieren“ or „Wiederherstellen“. */
export function ArchivableRowMenu({
  busy,
  archived,
  onEdit,
  onSetArchived,
}: {
  busy: boolean;
  archived: boolean;
  onEdit: () => void;
  onSetArchived: (archived: boolean) => void;
}) {
  const items: RowActionMenuItem[] = [
    { label: 'Bearbeiten', icon: <Pencil className="size-4" />, onSelect: onEdit },
    archived
      ? {
          label: 'Wiederherstellen',
          icon: <ArchiveRestore className="size-4" />,
          onSelect: () => onSetArchived(false),
        }
      : {
          label: 'Archivieren',
          icon: <Archive className="size-4" />,
          onSelect: () => onSetArchived(true),
          separatorBefore: true,
        },
  ];
  return (
    <div className="flex items-center justify-end gap-1">
      <InlinePending active={busy} />
      <RowActionsMenu actions={items} disabled={busy} />
    </div>
  );
}

/** The record's name, which opens it without the row's own click. */
export function RowNameButton({ name, onOpen }: { name: string; onOpen: () => void }) {
  return (
    <PlainButton
      className="block max-w-full truncate rounded-sm text-left text-sm font-medium"
      onClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
    >
      {name}
    </PlainButton>
  );
}
