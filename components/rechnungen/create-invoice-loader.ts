'use client';

import { lazyDialog } from '@/components/shared/lazy-dialog';

// Only Admin and Büro see the button. The dialog downloads on the button's
// intent, so a page's first load, and a field worker's, never carries it.
export const lazyCreateInvoiceDialog = lazyDialog(() =>
  import('./create-invoice-dialog').then((mod) => mod.PresetCreateInvoiceDialog),
);
