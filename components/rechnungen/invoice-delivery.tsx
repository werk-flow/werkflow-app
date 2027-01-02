'use client';

import { Mail, Stamp } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { use, useState, type ReactNode } from 'react';

import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';
import { DeliveryEntryList } from '@/components/delivery/delivery-entry-list';
import { RecordNextStep } from '@/components/shared/record-groups';
import { Section } from '@/components/shared/section';
import { SectionError } from '@/components/ui/section-error';
import { readInBackground } from '@/lib/data/background-read-client';
import { useClientRead } from '@/hooks/use-client-read';
import { useServerAction } from '@/hooks/use-server-action';
import type { DeliveryMailDefaults } from '@/lib/delivery/delivery-types';
import { useMountedWallClockTick } from '@/hooks/use-wall-clock-tick';
import { retryWindowEnd } from '@/lib/delivery/retry-window';
import { priorEmailAdvice } from '@/lib/delivery/failure-advice';
import { retryInvoiceDelivery } from '@/lib/invoices/delivery-actions';
import type { InvoiceDeliveryState, SendMode } from '@/lib/invoices/delivery-defaults';
import {
  ManualDeliveryDialog,
  SendInvoiceEmailDialog,
  type InvoiceDeliveries,
} from './invoice-delivery-dialogs';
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
function sendActions({ read, setOpen, prepareSend }: InvoiceSend, sendMode: SendMode) {
  return {
    preferred: {
      id: 'send',
      focusKey: 'invoice-send',
      // An unknown channel promises no e-mail: the press reads the channel again.
      label: sendMode === 'email' ? 'Per E-Mail senden' : 'Versand vorbereiten',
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

/** A later failure does not undo a successful delivery, including a manual one. */
export function sentInvoice(list: InvoiceDeliveryState['list']) {
  return list?.earlierSent || list?.entries.some((entry) => entry.state === 'sent');
}
export function InvoiceSendStep({ deliveries, send, children }: InvoiceSends & { children?: ReactNode }) {
  const { list, sendMode } = use(deliveries);
  // While a retry can still finish the same send, do not suggest a second email.
  const sending = list?.entries.filter((entry) => entry.state === 'sending') ?? [];
  const until = Math.max(0, ...sending.map((entry) => retryWindowEnd(entry) ?? 0));
  const now = useMountedWallClockTick(60_000, until > 0, until);
  if (sentInvoice(list)) return children;
  if (!sendMode || !list || (sending.length && (now === null || !until || now < until))) return null;
  const uncertain = priorEmailAdvice(list.entries, list.earlierEmail);
  const { preferred, manual } = sendActions(send, sendMode);
  return (
    <RecordNextStep
      step={{
        title: uncertain ? 'Versand unklar.' : 'Noch kein Versand.',
        detail:
          uncertain ??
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
 * is never sent again: it lists its deliveries only. The dialogs of both places live here, outside the
 * region that a failed read replaces.
 */
export function InvoiceDeliverySection({
  invoiceId,
  invoiceNumber,
  deliveries,
  send,
}: InvoiceSends & { invoiceId: string; invoiceNumber: string }) {
  const { list, sendMode } = use(deliveries);
  const { shown, stale } = useGroupRead(list, invoiceId);
  const router = useRouter();
  const retry = useServerAction(retryInvoiceDelivery);
  const actions = sendMode && sendActions(send, sendMode);
  return (
    <>
      {(!shown || (!list && !shown.total)) && (
        <Section
          title="Versand"
          state={{ kind: 'failed', message: 'Der Versand konnte nicht geladen werden' }}
        />
      )}
      {shown && ((!actions && list) || shown.total > 0) && (
        <StaleRegion
          stale={stale.stale}
          onRetry={stale.onRetry}
          notice="Der Versand konnte nicht geladen werden"
        >
          <Section
            title="Versand"
            count={shown.total}
            actions={
              actions && sentInvoice(list)
                ? [actions.manual, actions.preferred].map((step) => ({ ...step, outline: true }))
                : undefined
            }
            state={{
              kind: 'ready',
              content: (
                <>
                  {sentInvoice(list) && send.read.failure && <SectionError failure={send.read.failure} />}
                  <DeliveryEntryList
                    list={shown}
                    empty={NEVER_SENT}
                    host={
                      actions && {
                        retry: retry.run,
                        failureMessages: DELIVERY_FAILURE_MESSAGES,
                        onChange: () => router.refresh(),
                      }
                    }
                  />
                </>
              ),
            }}
          />
        </StaleRegion>
      )}
      {actions && shown && (
        <InvoiceSendDialogs
          invoiceId={invoiceId}
          invoiceNumber={invoiceNumber}
          deliveries={{ list: shown, ...stale }}
          send={send}
        />
      )}
    </>
  );
}

/**
 * The open send dialog. It stays through a refresh that cannot read the deliveries, and its send waits for the
 * retry: its attempt key makes a repeated press after an unclear answer the same send, and a new dialog could
 * send the invoice twice.
 */
function InvoiceSendDialogs({
  invoiceId,
  invoiceNumber,
  deliveries,
  send: { proposed, open, setOpen, prepareSend, onSent },
}: {
  invoiceId: string;
  invoiceNumber: string;
  deliveries: InvoiceDeliveries;
  send: InvoiceSend;
}) {
  const { list } = deliveries;
  return (
    <>
      {open === 'email' && proposed && (
        <SendInvoiceEmailDialog
          invoiceId={invoiceId}
          invoiceNumber={invoiceNumber}
          defaults={proposed}
          sentBefore={priorEmailAdvice(list.entries, list.earlierEmail)}
          deliveries={deliveries}
          onSent={onSent}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'manual' && (
        <ManualDeliveryDialog
          invoiceId={invoiceId}
          deliveries={deliveries}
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
