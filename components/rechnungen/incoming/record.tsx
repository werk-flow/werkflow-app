'use client';

import { useInvoiceReview } from './review-step';
import type { ReactNode } from 'react';
import { IncomingRecordFacts } from './record-skeleton';
import type { StandardRecord } from '@/components/shared/record-page-frame';
import { RecordPage } from '@/components/shared/record-page';
import { StaleRegion } from '@/components/shared/stale-region';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { StatusPill } from '@/components/ui/badge';
import { useGroupRead } from '@/hooks/use-group-read';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { formatBerlinDateTime } from '@/lib/utils';
import { incomingLabels } from '@/lib/incoming-invoices/list';
import type { IncomingSnapshot } from '@/lib/incoming-invoices/record-read';
import { InvoiceChecks } from './checks';
import { InvoiceHistory } from './history';
import { IncomingOriginal } from './original';
import { IncomingValues, IncomingLines } from './values';

type Props = { invoiceId: string; organizationId: string; read: IncomingSnapshot | 'missing' | null };
export function IncomingRecord({ invoiceId, organizationId, read }: Props) {
  useRealtimeRouterRefresh({
    tables: [
      'open_item_signals',
      'inventory_suppliers',
      'documents',
      'document_links',
      'installed_equipment',
      'job_assignments',
      'jobs',
      'personnel_document_releases',
      'personnel_documents',
      'profile_signals',
      'organization_members',
      'employee_records',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
    ],
  });
  const { shown, stale } = useGroupRead(read, organizationId + invoiceId);
  const review = useInvoiceReview(shown, organizationId, stale.stale);
  const back = { label: 'Eingangsrechnungen', href: '/rechnungen/eingang' };
  const number = shown && shown !== 'missing' ? shown.record.values?.invoice_number : null;
  return (
    <>
      <RecordPage
        back={back}
        fallback="Eingangsrechnung"
        number={number ?? ''}
        variant="standard"
        state={invoiceRecordState(shown, stale, organizationId, review)}
      />
      {review.dialog}
    </>
  );
}

function invoiceRecordState(
  shown: Props['read'],
  stale: ReturnType<typeof useGroupRead>['stale'],
  organizationId: string,
  review: ReturnType<typeof useInvoiceReview>,
): StandardRecord['state'] {
  if (!shown || shown === 'missing') return unavailableInvoice(shown);
  const { record } = shown;
  const { values, history, state } = record;
  const group = (id: string, title: string, children: ReactNode) => ({
    id,
    title,
    state: {
      kind: 'ready',
      content: (
        <StaleRegion stale={stale.stale} onRetry={stale.onRetry}>
          {children}
        </StaleRegion>
      ),
    } as const,
  });
  const page = {
    kind: 'ready' as const,
    title: values?.supplier_name ?? values?.seller_name ?? record.document.name,
    customer: values?.supplier_proposed
      ? 'Lieferant vorgeschlagen'
      : !values && 'Hochgeladen am ' + formatBerlinDateTime(record.registered_at) + ' Uhr',
    badges: (
      <StatusPill domain="incomingInvoice" state={state}>
        {incomingLabels[state]}
      </StatusPill>
    ),
    ...(review.next && { next: review.next }),
    ...(review.action && { action: review.action }),
    main:
      !values && review.form && !record.duplicates.length
        ? []
        : [group('pruefung', 'Prüfung', <InvoiceChecks record={record} />)],
    facts: [
      group('daten', '', review.form || (values ? <IncomingValues values={values} /> : 'Werte fehlen')),
    ],
    compareFacts: {
      mode: 'read' as const,
      pane: IncomingRecordFacts,
      original: [
        {
          id: 'original',
          region: (
            <IncomingOriginal
              stale={stale}
              key={record.document.id}
              snapshot={shown}
              organizationId={organizationId}
            />
          ),
        },
      ],
    },
    // Hidden while empty: a scan carries no line items.
    ...(values?.lines.length && {
      side: {
        afterMain: [
          {
            ...group('positionen', 'Positionen', <IncomingLines lines={values.lines} />),
            count: values.lines.length,
          },
        ],
      },
    }),
    history: [group('verlauf', 'Verlauf', <InvoiceHistory history={history} />)],
  };
  return review.form ? { ...page, compareFacts: { ...page.compareFacts, mode: 'form' } } : page;
}

function unavailableInvoice(shown: 'missing' | null): StandardRecord['state'] {
  return shown === 'missing'
    ? {
        kind: 'empty',
        empty: {
          title: 'Keine Rechnung gefunden',
          reason: 'Unter diesem Link ist in deiner Organisation keine Rechnung verfügbar.',
          action: (
            <Button asChild variant="outline">
              <Link href="/rechnungen/eingang">Zu den Eingangsrechnungen</Link>
            </Button>
          ),
        },
      }
    : {
        kind: 'failed',
        message: 'Eingangsrechnung konnte nicht geladen werden',
        detail: 'Prüfe deine Verbindung und versuche es erneut.',
      };
}
