import { useEffect, useState } from 'react';
import { HandoverRecord } from '@/components/rechnungen/handover-record';
import { HandoverPageSkeleton } from '@/components/rechnungen/handover-skeleton';
import { parseHandoverDetail } from '@/lib/accounting/handover-detail';
import type { HandoverRead } from '@/lib/accounting/handover-read';
import { batch, event, target } from '@/lib/testing/fixtures/accounting-handover';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';

declare global {
  interface Window {
    handoverView: HandoverRead['state'] | 'loading' | 'failed' | 'replacement' | 'unsupported';
    deferHandoverRefresh?: boolean;
    handoverReason?: string;
  }
}
export function AccountingHandoverFixture() {
  const [view, setView] = useState(window.handoverView);
  useEffect(() => {
    const refresh = () => setView(window.handoverView);
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, []);
  if (view === 'loading') return <HandoverPageSkeleton title="Januar 2026" />;
  const state = view === 'unsupported' || view === 'replacement' || view === 'failed' ? 'draft' : view;
  const events = [...batch.events];
  if (state !== 'draft') events.push(event('handed_over', 'Max Test'));
  if (state !== 'draft' && state !== 'handed_over') events.push(event('accepted'));
  if (state === 'rejected' || state === 'replaced')
    events.push({
      ...event('rejected', 'Bea Test'),
      reason: window.handoverReason ?? 'Abschlagsrechnungen bitte auf 1718 buchen, nicht auf 8400.',
    });
  if (state === 'replaced') events.push(event('replaced'));
  const empty = { documents: 0, bookings: 0, debit_cents: 0, credit_cents: 0, open_change_cents: 0 };
  const mixed = {
    covered_kinds: ['customer_invoice', 'customer_payment'],
    totals: { ...batch.totals, customer_payment: empty },
  };
  const saved = view === 'unsupported' ? { ...batch, ...mixed } : batch;
  const result =
    view === 'failed'
      ? null
      : {
          ...parseHandoverDetail({ ...saved, state, events }, target),
          predecessor: view === 'replacement' ? { id: batch.id.slice(0, -1) + '2', number: 2 } : null,
          successor: view === 'replaced' ? { id: batch.id.slice(0, -1) + '7', number: 7 } : null,
        };
  return <HandoverRecord month={target.month} organizationId={target.organizationId} result={result} />;
}
