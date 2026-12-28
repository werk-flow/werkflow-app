import { createContext, useContext } from 'react';
import { ExternalLink, Trash2, Pencil } from 'lucide-react';

import { RowActionsMenu } from '@/components/ui/row-actions-menu';

/** A menu or confirmation in a portal sits outside the list's inert subtree. */
export const StaleWorkList = createContext(false);

/** Details, Bearbeiten and Löschen of a job or project row. */
export function WorkRowMenu({
  onOpen,
  disabled,
  openDetails,
  openEdit,
  openDelete,
}: {
  onOpen: () => void;
  disabled: boolean;
  openDetails: () => void;
  openEdit: () => void;
  openDelete: () => void;
}) {
  if (useContext(StaleWorkList)) return null;
  return (
    <RowActionsMenu
      onOpen={onOpen}
      disabled={disabled}
      actions={[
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
      ]}
    />
  );
}
