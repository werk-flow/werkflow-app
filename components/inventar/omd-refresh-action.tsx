'use client';

import { useState } from 'react';
import { RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import type { InventoryOverview } from '@/lib/inventory/types';

// Only the office opens it; its module downloads on the first open while the button shows it is pending.
const OmdRefreshDialog = lazyDialog(() => import('./omd-refresh-dialog').then((mod) => mod.OmdRefreshDialog));

/** The header button that asks the wholesalers for current prices, with its dialog. */
export function OmdRefreshAction({ suppliers }: { suppliers: InventoryOverview['suppliers'] }) {
  const [open, setOpen] = useState(false);
  const waiting = OmdRefreshDialog.useWaiting(open);
  return (
    <>
      <Button variant="outline" className="gap-2" onClick={() => setOpen(true)} pending={waiting}>
        <RefreshCw className="size-4" />
        Preise vom Großhandel holen
      </Button>
      <OmdRefreshDialog.Dialog open={open} onOpenChange={setOpen} suppliers={suppliers} />
    </>
  );
}
