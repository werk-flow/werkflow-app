import { useEffect, useState } from 'react';
import { HandoverRecord } from '@/components/rechnungen/handover-record';
import { HandoverPageSkeleton } from '@/components/rechnungen/handover-skeleton';
import { parseHandoverDetail } from '@/lib/accounting/handover-detail';
import type { HandoverRead } from '@/lib/accounting/handover-read';
import { parseMonthPreview } from '@/lib/accounting/month-preview';
import { batch, event, target, correctionPreview } from '@/lib/testing/fixtures/accounting-handover';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

declare global {
  interface Window {
    handoverView: HandoverRead['state'] | 'loading' | 'failed' | 'replacement' | 'unsupported';
    comparison?: 'failed' | 'changed' | 'blocked' | 'settings' | 'entries';
    deferHandoverRefresh?: boolean;
    handoverReason?: string;
    /** False for a handover that was rejected without an acceptance before it. */
    handoverAccepted?: boolean;
  }
}
function comparisonExample(mode: Window['comparison']) {
  if (mode === 'failed') return null;
  const raw = correctionPreview(!!mode && mode !== 'settings');
  const [doc] = raw.documents;
  const [line] = raw.changes.documents[0]?.bookings ?? [];
  const card = batch.partners[0];
  if (!doc || !card) throw new Error('Missing document');
  if (mode === 'blocked') doc.partner.name = 'Wohnungsbaugenossenschaft Neuhausen und Umgebung eG';
  if (mode === 'entries' && doc.bookings[0]) doc.bookings[0].purpose = 'progress';
  const settings = mode === 'settings';
  if (settings) doc.partner.name = 'Hausverwaltung Birke';
  const changes = settings
    ? {
        ...raw.changes,
        documents: [],
        is_changed: true,
        unchanged_count: 1,
        partners: [{ holder_id: card.holder_id, before: [card], after: [doc.partner] }],
        settings: { adviser_number: { before: 1001, after: 1002 } },
      }
    : mode === 'entries' && line
      ? {
          ...raw.changes,
          documents: [
            {
              ...doc,
              bookings: [
                { ...line, purpose: 'progress', before: null },
                { ...line, after: null },
              ],
            },
          ],
        }
      : raw.changes;
  const findings =
    mode === 'blocked'
      ? [
          {
            reason: 'partner_name_not_allowed',
            partners: [doc.partner],
            documents: [doc],
            length: doc.partner.name.length,
            max_length: 50,
            characters: [],
            value: doc.partner.name,
          },
        ]
      : [];
  return {
    ...parseMonthPreview(
      { ...raw, changes, findings, fingerprint: settings ? 'ef'.repeat(32) : raw.fingerprint },
      batch.id,
    ),
    organizationId: target.organizationId,
  };
}
export function AccountingHandoverFixture() {
  const [view, setView] = useState(window.handoverView);
  const [comparison, setComparison] = useState(window.comparison);
  useEffect(() => {
    const refresh = () => {
      setView(window.handoverView);
      setComparison(window.comparison);
    };
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, []);
  if (view === 'loading')
    return (
      <HandoverPageSkeleton
        review={new URLSearchParams(location.search).has('korrektur')}
        title="Januar 2026"
      />
    );
  const state = view === 'unsupported' || view === 'replacement' || view === 'failed' ? 'draft' : view;
  const events = [...batch.events];
  if (state !== 'draft') events.push(event('handed_over', 'Max Test'));
  const accepted = state === 'accepted' || window.handoverAccepted !== false;
  if (state !== 'draft' && state !== 'handed_over' && accepted) events.push(event('accepted'));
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
  const saved =
    view === 'unsupported'
      ? { ...batch, ...mixed }
      : state === 'rejected' || (state === 'replaced' && comparison)
        ? {
            ...batch,
            items: batch.items.slice(0, 1),
            partners: batch.partners.slice(0, 1),
            totals: correctionPreview(false).totals,
          }
        : batch;
  const result =
    view === 'failed'
      ? null
      : {
          ...parseHandoverDetail({ ...saved, state, events }, target),
          correction: state === 'rejected' ? comparisonExample(comparison) : null,
          predecessor: view === 'replacement' ? { id: batch.id.slice(0, -1) + '2', number: 2 } : null,
          successor: view === 'replaced' ? { id: batch.id.slice(0, -1) + '7', number: 7 } : null,
        };
  return <HandoverRecord month={target.month} organizationId={target.organizationId} result={result} />;
}
