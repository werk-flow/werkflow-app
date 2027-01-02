'use client';

import { useState } from 'react';
import { Ellipsis, PackagePlus, ShoppingCart } from 'lucide-react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import type { PurchaseOrderTarget } from '@/lib/inventory/order-schemas';
import { materialSelectionIntent } from './lazy-material-selection-dialog';

// Only Admin and Büro open it, so its module downloads on the first intent.
const IdsShopDialog = lazyDialog(() => import('./ids-shop-dialog').then((mod) => mod.IdsShopDialog));

/** „Im Shop bestellen“: opens the dialog that opens a wholesaler's shop for the target. */
export function IdsShopAction({
  target,
  locations,
  take,
}: {
  /** The job or project the basket is for; without, the dialog asks. */
  target?: { kind: PurchaseOrderTarget['kind']; id: string } | undefined;
  locations?: ReadonlyArray<{ id: string; name: string; isActive: boolean }> | undefined;
  /** On the work record the office opens both commands from one menu. A cancelled target offers only stock. */
  take?: { onClick: () => void; disabled: boolean; pending: boolean };
}) {
  const [open, setOpen] = useState(false);
  const waiting = IdsShopDialog.useWaiting(open);
  const dialog = (
    <IdsShopDialog.Dialog open={open} onOpenChange={setOpen} target={target} locations={locations} />
  );
  if (take)
    return (
      <>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              label={target ? 'Im Shop bestellen oder aus Lager entnehmen' : 'Weitere Materialaktionen'}
              pending={waiting || take.pending}
            >
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              {...materialSelectionIntent}
              onSelect={take.onClick}
              disabled={take.disabled || take.pending}
            >
              <PackagePlus /> Aus Lager entnehmen
            </DropdownMenuItem>
            {target && (
              <DropdownMenuItem
                onFocus={IdsShopDialog.preload}
                onPointerEnter={IdsShopDialog.preload}
                onSelect={() => setOpen(true)}
              >
                <ShoppingCart /> Im Shop bestellen
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        {dialog}
      </>
    );
  return (
    <>
      <Button
        type="button"
        variant="outline"
        onPointerEnter={IdsShopDialog.preload}
        onFocus={IdsShopDialog.preload}
        onClick={() => setOpen(true)}
        pending={waiting}
      >
        <ShoppingCart />
        Im Shop bestellen
      </Button>
      {dialog}
    </>
  );
}
