'use client';

import { useState, type ReactNode } from 'react';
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
import type { CreditSource } from './credit-step';
import { InvoiceComparison } from './comparison';
import { InvoiceOrderChoice } from './order-choice';
import type { SupplierPayments } from '@/lib/incoming-invoices/payment-read';
import type { InvoiceReversals } from '@/lib/incoming-invoices/reversal-read';
import { ExpectedCredits } from './expected-credits';
import { useSupplierPayments } from './payments';
import { useInvoiceDecision } from './next-step';
import { useInvoiceReversals } from './reversal-dialog';
import { OrderLinkHistory, type EntryMenu, type ReversalRead } from './reversal-row';
import { useSkontoDay } from './skonto-field';
import { InvoiceChecks } from './checks';
import { InvoiceHistory } from './history';
import { IncomingOriginal } from './original';
import { IncomingValues, IncomingLines } from './values';

type InvoiceRead = IncomingSnapshot &
  CreditSource & {
    payments?: Promise<SupplierPayments | null>;
    reversals?: Promise<InvoiceReversals | null>;
  };
type Props = { invoiceId: string; organizationId: string; read: InvoiceRead | 'missing' | null };
export function IncomingRecord({ invoiceId, organizationId, read }: Props) {
  useRealtimeRouterRefresh({
    tables: [
      'open_item_signals',
      // Set-off choices use the shared open-items query.
      'invoices',
      'inventory_page_signals',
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

function originalPane(
  snapshot: InvoiceRead,
  stale: ReturnType<typeof useGroupRead>['stale'],
  organizationId: string,
) {
  return [
    {
      id: 'original',
      region: (
        <IncomingOriginal
          stale={stale}
          key={snapshot.record.document.id}
          snapshot={snapshot}
          organizationId={organizationId}
        />
      ),
    },
  ];
}

type RegionProps = {
  shown: InvoiceRead;
  record: InvoiceRead['record'];
  stale: StaleInvoice;
  entries: ReversalRead;
  decision: ReturnType<typeof useInvoiceDecision>;
  menu: EntryMenu;
  linkOrder: () => void;
};
/** The regions whose entries can be taken back. Each reads on its own. */
function invoiceRegions({ shown, record, stale, entries, decision, menu, linkOrder }: RegionProps) {
  const credits = (
    <ExpectedCredits
      record={record}
      read={shown.credits}
      history={entries}
      control={decision.credit}
      locked={decision.creditLocked}
      menu={menu}
    />
  );
  const comparison = (
    <InvoiceComparison
      record={record}
      read={stale.stale ? null : (shown.comparison ?? null)}
      history={entries}
      linkOrder={decision.available ? linkOrder : null}
      menu={menu}
    />
  );
  return {
    credits: shown.reversals ? [{ id: 'credits', region: credits }] : [],
    comparison: shown.comparison ? [{ id: 'vergleich', region: comparison }] : [],
    past: (
      <>
        {shown.reversals && !shown.comparison && (
          <OrderLinkHistory record={record} read={entries} menu={menu} />
        )}
        <InvoiceHistory history={record.history} />
      </>
    ),
  };
}

function linesBeside(
  lines: NonNullable<InvoiceRead['record']['values']>['lines'] | undefined,
  group: ReturnType<typeof incomingGroup>,
) {
  // Hidden while empty: a scan carries no line items.
  if (!lines?.length) return {};
  const positions = group('positionen', 'Positionen', <IncomingLines lines={lines} />);
  return { side: { afterMain: [{ ...positions, count: lines.length }] } };
}

type ReadyProps = {
  shown: InvoiceRead;
  stale: ReturnType<typeof useGroupRead>['stale'];
  organizationId: string;
};
function ReadyInvoice({ shown, stale, organizationId }: ReadyProps) {
  const skonto = useSkontoDay(shown.record, organizationId);
  const record =
    shown.record.values && skonto.saving
      ? { ...shown.record, values: { ...shown.record.values, skonto_until: skonto.day } }
      : shown.record;
  const [linking, setLinking] = useState(false);
  const payments = useSupplierPayments(record, stale.stale ? null : (shown.payments ?? null));
  const document = { organizationId, invoiceId: record.id };
  const entries = stale.stale ? null : (shown.reversals ?? null);
  const reversals = useInvoiceReversals(document, entries, payments.settled);
  const decision = useInvoiceDecision(
    { ...shown, record },
    organizationId,
    stale,
    skonto.saving,
    linking || reversals.locked,
    payments,
    reversals.answer,
  );
  const { tools, dialog, form, canEditDay } = decision;
  const { values, state } = record;
  const group = incomingGroup(stale);
  const day = canEditDay ? skonto.facts : null;
  const facts = values ? <IncomingValues values={values} skontoField={day} /> : 'Werte fehlen';
  const checks = <InvoiceChecks record={record} skonto={canEditDay ? skonto.field : null} />;
  const menu = reversals.menu(decision.available);
  const regions = invoiceRegions({
    shown,
    record,
    stale,
    entries,
    decision,
    menu,
    linkOrder: () => setLinking(true),
  });
  const main = !values && form && !record.duplicates.length ? [] : [group('pruefung', 'Prüfung', checks)];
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
          main: [
            ...(state === 'approved' ? [...regions.credits, ...main] : [...main, ...regions.credits]),
            ...regions.comparison,
            ...payments.groups(decision.available, menu),
          ],
          facts: [group('daten', '', form || facts)],
          compareFacts: {
            ...(form ? { mode: 'form' as const } : { mode: 'read' as const }),
            pane: IncomingRecordFacts,
            original: originalPane(shown, stale, organizationId),
          },
          ...linesBeside(values?.lines, group),
          history: [group('verlauf', 'Verlauf', regions.past)],
        }}
      />
      {dialog}
      {payments.dialog}
      {reversals.dialog}
      {linking && <InvoiceOrderChoice invoiceId={record.id} onClose={() => setLinking(false)} />}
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
