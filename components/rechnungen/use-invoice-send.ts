'use client';

import { useState } from 'react';

import { useClientRead } from '@/hooks/use-client-read';
import { readInBackground } from '@/lib/data/background-read-client';
import type { DeliveryMailDefaults } from '@/lib/delivery/delivery-types';

/**
 * The proposal of an issued invoice's next email and which dialog is open. The next step and „Versand“
 * share one, so a press in either opens the same dialog.
 */
export function useInvoiceSend(invoiceId: string) {
  const [proposed, setProposed] = useState<DeliveryMailDefaults | null>(null);
  const [requested, setRequested] = useState<'preferred' | 'email' | null>(null);
  const [open, setOpen] = useState<'email' | 'manual' | null>(null);
  const read = useClientRead({
    read: (signal) => readInBackground('invoice-delivery-defaults', { invoiceId }, signal),
    deps: [invoiceId],
    enabled: requested !== null,
    failureMessage: 'Die Versandvorschläge konnten nicht geladen werden.',
  });
  if (requested && !read.loading && read.data) {
    setProposed(read.data.defaults);
    setOpen(requested === 'email' ? 'email' : read.data.defaults.preferPost ? 'manual' : 'email');
    setRequested(null);
  }
  const prepareSend = (email = false) => {
    if (requested) read.reload();
    setRequested(email ? 'email' : 'preferred');
  };
  return { proposed, read, open, setOpen, prepareSend };
}

export type InvoiceSend = ReturnType<typeof useInvoiceSend>;
