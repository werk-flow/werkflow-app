'use client';

import { Archive, ArchiveRestore, Pencil } from 'lucide-react';

import { StatusPill } from '@/components/ui/badge';
import { InlinePending } from '@/components/ui/inline-pending';
import { PlainButton } from '@/components/ui/plain-button';
import { RowActionsMenu, type RowActionMenuItem } from '@/components/ui/row-actions-menu';

// The row parts of a catalog list whose records open in a dialog and are
// archived, never deleted: Leistungen, Leistungspakete and Textbausteine.

export type ArchivableRowActions<Entry> = {
  onEdit: (entry: Entry) => void;
  onSetArchived: (entry: Entry, archived: boolean) => void;
  isBusy: (id: string) => boolean;
};

/** The row's menu with its pending marker: „Bearbeiten“, and „Archivieren“ or „Wiederherstellen“. */
export function ArchivableRowMenu<Entry extends { id: string; archived: boolean }>({
  entry,
  actions,
}: {
  entry: Entry;
  actions: ArchivableRowActions<Entry>;
}) {
  const busy = actions.isBusy(entry.id);
  const items: RowActionMenuItem[] = [
    { label: 'Bearbeiten', icon: <Pencil className="size-4" />, onSelect: () => actions.onEdit(entry) },
    entry.archived
      ? {
          label: 'Wiederherstellen',
          icon: <ArchiveRestore className="size-4" />,
          onSelect: () => actions.onSetArchived(entry, false),
        }
      : {
          label: 'Archivieren',
          icon: <Archive className="size-4" />,
          onSelect: () => actions.onSetArchived(entry, true),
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
export function RowNameButton({
  name,
  onOpen,
  disabled,
}: {
  name: string;
  onOpen: () => void;
  disabled?: boolean;
}) {
  return (
    <PlainButton
      title={name}
      disabled={disabled}
      className="press-link min-w-0 max-w-full truncate rounded-sm text-left font-semibold hover:underline"
      onClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
    >
      {name}
    </PlainButton>
  );
}

export function ArchivedPill() {
  return (
    <StatusPill domain="archive" state="archived">
      Archiviert
    </StatusPill>
  );
}
