'use client';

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
import { useInvoiceDecision } from './next-step';
import { useSkontoDay } from './skonto-field';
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
  if (!shown || shown === 'missing') return <IncomingFrame state={unavailableInvoice(shown)} />;
  return (
    <ReadyInvoice
      key={organizationId + invoiceId}
      shown={shown}
      stale={stale}
      organizationId={organizationId}
    />
  );
}
function IncomingFrame({ state, number = '' }: { state: StandardRecord['state']; number?: string }) {
  return (
    <RecordPage
      back={{ label: 'Eingangsrechnungen', href: '/rechnungen/eingang' }}
      fallback="Eingangsrechnung"
      number={number}
      variant="standard"
      state={state}
    />
  );
}

type StaleInvoice = ReturnType<typeof useGroupRead>['stale'];
function incomingGroup(stale: StaleInvoice) {
  return (id: string, title: string, children: ReactNode) => ({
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
}

function ReadyInvoice({
  shown,
  stale,
  organizationId,
}: {
  shown: IncomingSnapshot;
  stale: ReturnType<typeof useGroupRead>['stale'];
  organizationId: string;
}) {
  const skonto = useSkontoDay(shown.record, organizationId);
  const record =
    shown.record.values && skonto.saving
      ? { ...shown.record, values: { ...shown.record.values, skonto_until: skonto.day } }
      : shown.record;
  const { tools, dialog, form, canEditDay } = useInvoiceDecision(
    { ...shown, record },
    organizationId,
    stale,
    skonto.saving,
  );
  const { values, history, state } = record;
  const group = incomingGroup(stale);
  const facts = values ? (
    canEditDay && skonto.facts ? (
      <IncomingValues values={values} skontoField={skonto.facts} />
    ) : (
      <IncomingValues values={values} />
    )
  ) : (
    'Werte fehlen'
  );
  return (
    <>
      <IncomingFrame
        number={values?.invoice_number ?? ''}
        state={{
          ...tools,
          kind: 'ready',
          title: values?.supplier_name ?? values?.seller_name ?? record.document.name,
          customer: values?.supplier_proposed
            ? 'Lieferant vorgeschlagen'
            : !values && 'Hochgeladen am ' + formatBerlinDateTime(record.registered_at) + ' Uhr',
          badges: (
            <StatusPill domain="incomingInvoice" state={state}>
              {incomingLabels[state]}
            </StatusPill>
          ),
          main:
            !values && form && !record.duplicates.length
              ? []
              : [
                  group(
                    'pruefung',
                    'Prüfung',
                    <InvoiceChecks record={record} skonto={canEditDay ? skonto.field : null} />,
                  ),
                ],
          facts: [group('daten', '', form || facts)],
          compareFacts: {
            mode: form ? 'form' : 'read',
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
        }}
      />
      {dialog}
    </>
  );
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
