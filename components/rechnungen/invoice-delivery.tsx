'use client';

import { Mail, Stamp } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { DeliveryEntryList } from '@/components/delivery/delivery-entry-list';
import { SectionTitle } from '@/components/shared/section-title';
import { SectionError } from '@/components/ui/section-error';
import { readInBackground } from '@/lib/data/background-read-client';
import { useClientRead } from '@/hooks/use-client-read';
import { Button } from '@/components/ui/button';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { useServerAction } from '@/hooks/use-server-action';
import type { DeliveryList, DeliveryMailDefaults } from '@/lib/delivery/delivery-types';
import type { InvoiceMailDefaults } from '@/lib/invoices/delivery-defaults';
import { priorEmailAdvice } from '@/lib/delivery/failure-advice';
import { retryInvoiceDelivery } from '@/lib/invoices/delivery-actions';
import { ManualDeliveryDialog, SendInvoiceEmailDialog } from './invoice-delivery-dialogs';
import { DELIVERY_FAILURE_MESSAGES } from './invoice-delivery-messages';

const EMPTY_SENDS = {
  open: {
    title: 'Noch kein Versand.',
    description: 'Sende die Rechnung per E-Mail oder vermerke, dass sie per Post rausging.',
  },
  cancelled: {
    title: 'Nicht versendet.',
    description: 'Die Rechnung ist storniert und wird nicht mehr versendet.',
  },
};

/**
 * „Versand“ of an issued invoice: send it by email, mark it as sent by post
 * or by hand, and every delivery with its state, a failed one with „Erneut
 * senden“. A cancelled invoice is never sent again: it lists its deliveries
 * only. Other sessions' sends arrive through Realtime.
 */
export function InvoiceDeliveries({
  invoiceId,
  invoiceNumber,
  list,
  defaults,
}: {
  invoiceId: string;
  invoiceNumber: string;
  list: DeliveryList;
  /** What the email form proposes; null for a cancelled invoice, which takes no further send. */
  defaults: InvoiceMailDefaults | null;
}) {
  useRealtimeRouterRefresh({ tables: ['document_deliveries', 'clients'] });
  const router = useRouter();
  const retry = useServerAction(retryInvoiceDelivery);
  const { proposed, read, open, setOpen, prepareSend } = useInvoiceSendProposal(invoiceId);
  return (
    <section aria-labelledby="invoice-delivery-title" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <SectionTitle as="h2" id="invoice-delivery-title" className="mr-auto">
          Versand
        </SectionTitle>
        {defaults && (
          <>
            <Button
              type="button"
              variant="outline"
              pending={read.loading}
              disabled={read.loading}
              onClick={() => setOpen('manual')}
            >
              <Stamp className="size-4" />
              Als manuell versendet markieren
            </Button>
            <Button
              type="button"
              pending={read.loading}
              disabled={read.loading}
              onClick={() => void prepareSend()}
            >
              <Mail className="size-4" />
              {defaults.preferPost ? 'Versand vorbereiten' : 'Per E-Mail senden'}
            </Button>
          </>
        )}
      </div>
      {read.failure && <SectionError failure={read.failure} />}
      <DeliveryEntryList
        list={list}
        empty={defaults ? EMPTY_SENDS.open : EMPTY_SENDS.cancelled}
        host={
          defaults && {
            retry: retry.run,
            failureMessages: DELIVERY_FAILURE_MESSAGES,
            onChange: () => router.refresh(),
          }
        }
      />
      {defaults && open === 'email' && (
        <SendInvoiceEmailDialog
          invoiceId={invoiceId}
          invoiceNumber={invoiceNumber}
          defaults={proposed ?? defaults}
          sentBefore={priorEmailAdvice(list.entries)}
          onClose={() => setOpen(null)}
        />
      )}
      {defaults && open === 'manual' && (
        <ManualDeliveryDialog
          invoiceId={invoiceId}
          onClose={() => setOpen(null)}
          onEmail={() => {
            setOpen(null);
            prepareSend(true);
          }}
        />
      )}
    </section>
  );
}

function useInvoiceSendProposal(invoiceId: string) {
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
