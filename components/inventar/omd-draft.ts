import { useRef } from 'react';
import { abandonWholesalerImport } from '@/lib/inventory/wholesaler-import-actions';

/** Drops an OMD draft the office leaves; a failure leaves it for the person's 12-hour sweep. */
async function dropOmdDraft(importId: string): Promise<boolean> {
  const dropped = await abandonWholesalerImport({ importId }).catch(() => null);
  return dropped?.success ?? false;
}

export function abandonOmdDraft(importId: string): void {
  void dropOmdDraft(importId);
}

/**
 * The OMD draft an article dialog shows, dropped when the dialog closes by any
 * of its ways. The close owns it, since an effect may not start a write.
 */
export function useOmdDraftOnClose(onOpenChange: (open: boolean) => void) {
  const held = useRef<string | null>(null);
  const track = (importId: string | null) => {
    // A fetch after leaving and reopening the „Preise“ tab replaces the draft the tab showed.
    if (importId && held.current && held.current !== importId) abandonOmdDraft(held.current);
    held.current = importId;
  };
  const close = (open: boolean) => {
    if (!open && held.current) {
      abandonOmdDraft(held.current);
      held.current = null;
    }
    onOpenChange(open);
  };
  return { track, close };
}
