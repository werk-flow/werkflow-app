import { ExternalLink, Trash2, Pencil } from 'lucide-react';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import type { RowActionMenuItem } from '@/components/ui/row-actions-menu';

// Both row types load the confirmation on menu intent, alongside their edit form.
export const lazyDeleteWorkDialog = lazyDialog(() =>
  import('./delete-work-dialog').then((mod) => mod.DeleteWorkDialog),
);

/** Details, Bearbeiten and Löschen of a job or project row. */
export function rowMenuActions({
  openDetails,
  openEdit,
  openDelete,
}: {
  openDetails: () => void;
  openEdit: () => void;
  openDelete: () => void;
}): RowActionMenuItem[] {
  return [
    {
      label: 'Details anzeigen',
      icon: <ExternalLink className="size-4" />,
      onSelect: openDetails,
    },
    {
      label: 'Bearbeiten',
      icon: <Pencil className="size-4" />,
      onSelect: openEdit,
    },
    {
      label: 'Löschen',
      icon: <Trash2 className="size-4" />,
      onSelect: openDelete,
      variant: 'destructive',
      separatorBefore: true,
    },
  ];
}
