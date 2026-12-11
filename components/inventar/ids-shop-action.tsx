'use client';

import { useState } from 'react';
import { ShoppingCart } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import type { PurchaseOrderTarget } from '@/lib/inventory/order-schemas';
import { cn } from '@/lib/utils';

// Only Admin and Büro open it, so its module downloads on the first intent.
const IdsShopDialog = lazyDialog(() => import('./ids-shop-dialog').then((mod) => mod.IdsShopDialog));

/** „Im Shop bestellen“: opens the dialog that opens a wholesaler's shop for the target. */
export function IdsShopAction({
  target,
  locations,
  compact = false,
}: {
  /** The job or project the basket is for; without, the dialog asks. */
  target?: { kind: PurchaseOrderTarget['kind']; id: string } | undefined;
  locations?: ReadonlyArray<{ id: string; name: string; isActive: boolean }> | undefined;
  /** The small ghost button of a section header. */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const waiting = IdsShopDialog.useWaiting(open);
  return (
    <>
      <Button
        type="button"
        variant={compact ? 'ghost' : 'outline'}
        size={compact ? 'sm' : 'default'}
        className={cn('gap-1', compact ? 'h-8 text-xs' : 'gap-2')}
        onPointerEnter={IdsShopDialog.preload}
        onFocus={IdsShopDialog.preload}
        onClick={() => setOpen(true)}
        pending={waiting}
      >
        <ShoppingCart className={compact ? 'size-3.5' : 'size-4'} aria-hidden="true" />
        Im Shop bestellen
      </Button>
      <IdsShopDialog.Dialog open={open} onOpenChange={setOpen} target={target} locations={locations} />
    </>
  );
}
