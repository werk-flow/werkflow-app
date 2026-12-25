'use client';

import { Mail, Stamp } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { use, useState } from 'react';

import { DeliveryEntryList } from '@/components/delivery/delivery-entry-list';
import { RecordNextStep } from '@/components/shared/record-groups';
import { Section } from '@/components/shared/section';
import { SectionError } from '@/components/ui/section-error';
import { readInBackground } from '@/lib/data/background-read-client';
import { useClientRead } from '@/hooks/use-client-read';
import { useServerAction } from '@/hooks/use-server-action';
import type { DeliveryMailDefaults } from '@/lib/delivery/delivery-types';
import { priorEmailAdvice } from '@/lib/delivery/failure-advice';
import { retryInvoiceDelivery } from '@/lib/invoices/delivery-actions';
import type { InvoiceDeliveryState } from '@/lib/invoices/delivery-defaults';
import { ManualDeliveryDialog, SendInvoiceEmailDialog } from './invoice-delivery-dialogs';
import { DELIVERY_FAILURE_MESSAGES } from './invoice-delivery-messages';

const NEVER_SENT = {
  title: 'Nicht versendet.',
  reason: 'Die Rechnung wurde storniert, bevor sie rausging.',
  nextStep: 'Sie wird nicht mehr versendet.',
};

/**
 * The proposal of an issued invoice's next email and which dialog is open. The next step and „Versand“
 * share one, so a press in either opens the same dialog. `sent` once a send of this page is recorded.
 */
export function useInvoiceSend(invoiceId: string) {
  const [proposed, setProposed] = useState<DeliveryMailDefaults | null>(null);
  const [requested, setRequested] = useState<'preferred' | 'email' | null>(null);
  const [open, setOpen] = useState<'email' | 'manual' | null>(null);
  const [sent, setSent] = useState(false);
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
  return { proposed, read, open, setOpen, prepareSend, sent, onSent: () => setSent(true) };
}

type InvoiceSend = ReturnType<typeof useInvoiceSend>;

type InvoiceSends = { deliveries: Promise<InvoiceDeliveryState>; send: InvoiceSend };

/**
 * The two ways an issued invoice goes out, the recipient's preferred channel first. A button of the next step
 * and the one that replaces it at „Versand“ share a focus key, so the keyboard keeps its place.
 */
function sendActions({ read, setOpen, prepareSend }: InvoiceSend, sendMode: 'email' | 'post') {
  return {
    preferred: {
      id: 'send',
      focusKey: 'invoice-send',
      label: sendMode === 'post' ? 'Versand vorbereiten' : 'Per E-Mail senden',
      icon: Mail,
      pending: read.loading,
      onClick: () => prepareSend(),
    },
    manual: {
      id: 'send-manually',
      focusKey: 'invoice-send-manually',
      label: 'Als manuell versendet markieren',
      icon: Stamp,
      pending: read.loading,
      onClick: () => setOpen('manual'),
    },
  };
}

/**
 * The next step of an issued invoice nobody sent yet. Nothing once it went out or while that is unknown.
 * After the first send its buttons wait for the read that takes the step away.
 */
export function InvoiceSendStep({ deliveries, send }: InvoiceSends) {
  const { list, sendMode } = use(deliveries);
  if (!sendMode || list?.total !== 0) return null;
  const { preferred, manual } = sendActions(send, sendMode);
  return (
    <RecordNextStep
      step={{
        title: 'Noch kein Versand.',
        detail:
          'Die Rechnung ging noch nicht raus. Sende sie per E-Mail oder vermerke, dass sie per Post rausging.',
        action: { ...preferred, pending: preferred.pending || send.sent },
        secondary: [{ ...manual, pending: manual.pending || send.sent }],
        ...(send.read.failure && { feedback: <SectionError failure={send.read.failure} /> }),
      }}
    />
  );
}

/**
 * „Versand“ of an issued invoice: every delivery with its state, a failed one with „Erneut senden“, and the
 * two ways to send it again. Before the first send the next step says so in its place. A cancelled invoice
 * is never sent again: it lists its deliveries only. The dialogs of both places live here.
 */
export function InvoiceDeliverySection({
  invoiceId,
  invoiceNumber,
  deliveries,
  send,
}: InvoiceSends & { invoiceId: string; invoiceNumber: string }) {
  const { list, sendMode } = use(deliveries);
  const router = useRouter();
  const retry = useServerAction(retryInvoiceDelivery);
  const { proposed, read, open, setOpen, prepareSend, onSent } = send;
  if (!list)
    return (
      <Section
        title="Versand"
        state={{ kind: 'failed', message: 'Der Versand konnte nicht geladen werden' }}
      />
    );
  const actions = sendMode && sendActions(send, sendMode);
  return (
    <>
      {(!actions || list.total > 0) && (
        <Section
          title="Versand"
          {...(list.total > 0 && { count: list.total })}
          {...(actions && {
            actions: [actions.manual, actions.preferred].map((step) => ({
              ...step,
              variant: 'outline' as const,
            })),
          })}
          state={{
            kind: 'ready',
            content: (
              <div className="space-y-3">
                {read.failure && <SectionError failure={read.failure} />}
                <DeliveryEntryList
                  list={list}
                  empty={NEVER_SENT}
                  host={
                    actions && {
                      retry: retry.run,
                      failureMessages: DELIVERY_FAILURE_MESSAGES,
                      onChange: () => router.refresh(),
                    }
                  }
                />
              </div>
            ),
          }}
        />
      )}
      {actions && open === 'email' && proposed && (
        <SendInvoiceEmailDialog
          invoiceId={invoiceId}
          invoiceNumber={invoiceNumber}
          defaults={proposed}
          sentBefore={priorEmailAdvice(list.entries)}
          onSent={onSent}
          onClose={() => setOpen(null)}
        />
      )}
      {actions && open === 'manual' && (
        <ManualDeliveryDialog
          invoiceId={invoiceId}
          onSent={onSent}
          onClose={() => setOpen(null)}
          onEmail={() => {
            setOpen(null);
            prepareSend(true);
          }}
        />
      )}
    </>
  );
}
