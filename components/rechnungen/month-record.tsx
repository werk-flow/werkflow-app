'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { describeFailure } from '@werkflow/copy/action-messages';
import { RecordPage } from '@/components/shared/record-page';
import { RecordNextStep } from '@/components/shared/record-groups';
import type { StandardRecord } from '@/components/shared/record-page-frame';
import { StaleRegion } from '@/components/shared/stale-region';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useGroupRead } from '@/hooks/use-group-read';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { MonthRead } from '@/lib/accounting/month-read';
import { ACCOUNTING_HANDOVER_LABELS } from '@/lib/accounting/months';
import { formatBerlin } from '@/lib/utils';
import { MONTHS_BACK } from './month-skeleton';
import { MonthDocuments, MonthControls } from './month-documents';
import { useMonthClose } from './month-close';
import { useMonthPartner } from './month-partner';
import { MonthFindings, monthStep } from './month-findings';

type Retained = ReturnType<typeof useGroupRead<MonthRead>>;
function monthNotice(
  title: string,
  shown: Extract<MonthRead, string>,
  stale: Retained['stale'],
): StandardRecord['state'] {
  const setup = shown === 'no-accounts';
  const unsupported = shown === 'unsupported';
  const message = setup
    ? 'Trag zuerst die Konten ein.'
    : unsupported
      ? 'Diese Übergabe enthält Zahlungen oder Rechnungen von Lieferanten. Dafür kann WerkFlow noch keine Datei erstellen.'
      : 'In diesem Monat gibt es nichts zu übergeben.';
  return {
    kind: 'ready',
    title,
    next: {
      region: (
        <StaleRegion stale={stale.stale} onRetry={stale.onRetry}>
          <RecordNextStep
            step={{
              title: message,
              content: (
                <Button variant="outline" asChild>
                  <Link href={setup ? '/einstellungen/buchhaltung' : MONTHS_BACK.href}>
                    {setup ? 'Konten eintragen' : 'Zur Buchhaltung'}
                  </Link>
                </Button>
              ),
            }}
          />
        </StaleRegion>
      ),
    },
  };
}
/** Stale data locks the next step, except for repeating a close that got no answer. */
function MonthNext({
  stale: { stale, onRetry },
  replay,
  children,
}: {
  stale: Retained['stale'];
  replay: boolean;
  children: ReactNode;
}) {
  return (
    <div>
      <StaleRegion stale={stale} onRetry={onRetry}>
        {null}
      </StaleRegion>
      <StaleRegion stale={stale && !replay} onRetry={onRetry} notice={null}>
        {children}
      </StaleRegion>
    </div>
  );
}
const monthFailed: StandardRecord['state'] = {
  kind: 'failed',
  message: 'Der Monat konnte nicht geladen werden',
  detail: describeFailure('load_failed', {}, 'Bitte versuche es erneut.'),
};
export function monthState(
  title: string,
  { shown, step, replay }: ReturnType<typeof useMonthClose>,
  stale: Retained['stale'],
  partner: ReturnType<typeof useMonthPartner>,
): StandardRecord['state'] {
  if (!shown) return monthFailed;
  if (typeof shown === 'string') return monthNotice(title, shown, stale);
  const n = shown.findings.length;
  const count = shown.documents.length;
  return {
    kind: 'ready',
    title,
    badges: (
      <StatusPill domain="accountingHandover" state="open">
        {ACCOUNTING_HANDOVER_LABELS.open}
      </StatusPill>
    ),
    customer: n ? `${n} ${n === 1 ? 'Punkt' : 'Punkte'} zu klären` : step ? 'Alles geklärt' : undefined,
    next: {
      region: (
        <MonthNext stale={stale} replay={replay}>
          <RecordNextStep step={step ?? monthStep(shown, partner)} />
        </MonthNext>
      ),
    },
    main:
      n > 1
        ? [
            {
              id: 'punkte',
              title: 'Außerdem zu klären',
              count: n - 1,
              state: {
                kind: 'ready',
                content: (
                  <StaleRegion stale={stale.stale} onRetry={stale.onRetry} notice={null} className="divide-y">
                    <MonthFindings findings={shown.findings} partner={partner} />
                  </StaleRegion>
                ),
              },
            },
          ]
        : [],
    facts: [
      {
        id: 'summen',
        title: 'Kontrollsummen',
        state: {
          kind: 'ready',
          content: (
            <StaleRegion stale={stale.stale} onRetry={stale.onRetry} notice={null} className="divide-y">
              <MonthControls preview={shown} />
            </StaleRegion>
          ),
        },
      },
    ],
    continuation: count
      ? [
          {
            id: 'belege',
            title: 'Belege',
            count,
            state: {
              kind: 'ready',
              content: (
                <StaleRegion stale={stale.stale} onRetry={stale.onRetry} notice={null} className="divide-y">
                  <MonthDocuments documents={shown.documents} />
                </StaleRegion>
              ),
            },
          },
        ]
      : [],
  };
}

export function MonthRecord({ month, result }: { month: string; result: MonthRead | null }) {
  useRealtimeRouterRefresh({
    tables: [
      'invoices',
      'documents',
      'clients',
      'inventory_suppliers',
      'open_item_signals',
      'organization_members',
      'employee_records',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
    ],
  });
  const read = useGroupRead(result, month);
  const title = formatBerlin(month + '-01', 'monthYear');
  const close = useMonthClose(month, read.shown, read.stale.stale);
  const partner = useMonthPartner(close.shown);
  return (
    <>
      <RecordPage
        variant="standard"
        back={MONTHS_BACK}
        number={title}
        state={monthState(title, close, read.stale, partner)}
      />
      {partner.dialog}
    </>
  );
}
