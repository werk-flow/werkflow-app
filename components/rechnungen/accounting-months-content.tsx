'use client';

import { addLocalMonthsClamped } from '@werkflow/domain/berlin';
import Link from 'next/link';

import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { RegionContent, type RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button } from '@/components/ui/button';
import { TextLink } from '@/components/ui/text-link';
import { useBusinessDayRefresh } from '@/hooks/use-business-day-refresh';
import { useGroupRead } from '@/hooks/use-group-read';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { accountingSummary } from '@/lib/accounting/months';
import type { AccountingMonths } from '@/lib/accounting/months-read';
import { formatBerlin, formatGermanDate } from '@/lib/utils';
import { AccountingMonthRows } from './accounting-months-list';
import { AccountingSettingsNote, AccountingSummary } from './accounting-months-skeleton';
import { ACCOUNTING_MONTHS_HEAD } from './invoice-area';

const ACCOUNTING_SETTINGS = '/einstellungen/buchhaltung';

function monthResults(result: AccountingMonths | null): RegionState {
  if (!result) return { kind: 'failed', message: 'Die Übergaben konnten nicht geladen werden' };
  if (result.kind === 'no-accounts') {
    return {
      kind: 'empty',
      empty: {
        title: 'Noch keine Konten eingetragen',
        reason:
          'Frag deine Steuerberatung nach Beraternummer, Mandantennummer und Konten. Danach kannst du ihr die Rechnungen übergeben.',
        action: (
          <Button asChild variant="outline">
            <Link href={ACCOUNTING_SETTINGS}>Konten eintragen</Link>
          </Button>
        ),
      },
    };
  }
  if (result.kind === 'no-months') {
    const next = formatGermanDate(addLocalMonthsClamped(result.month, 1));
    const month = formatBerlin(result.month, 'monthYear').split(' ')[0];
    return {
      kind: 'empty',
      empty: {
        title: 'Noch nichts zu übergeben',
        reason: `Ab dem ${next} siehst du hier den ${month}, wenn es dafür Belege gibt.`,
        done: true,
      },
    };
  }
  return { kind: 'ready', content: <AccountingMonthRows months={result.rows} /> };
}

export function AccountingMonthsContent({ result }: { result: AccountingMonths | null }) {
  const refresh = useRealtimeRouterRefresh({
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
  useBusinessDayRefresh(refresh);
  const { shown, stale } = useGroupRead(result);
  const state = monthResults(shown);
  return (
    <ListPage
      title={ACCOUNTING_MONTHS_HEAD.title}
      nav={ACCOUNTING_MONTHS_HEAD.nav}
      summary={<AccountingSummary>{accountingSummary(shown)}</AccountingSummary>}
    >
      <ListPageContent
        results={
          stale.stale
            ? {
                kind: 'ready',
                content: (
                  <StaleRegion stale onRetry={stale.onRetry}>
                    <RegionContent state={state} />
                  </StaleRegion>
                ),
              }
            : state
        }
        sections={
          shown?.kind !== 'no-accounts' && (
            <AccountingSettingsNote
              settings={<TextLink href={ACCOUNTING_SETTINGS}>Einstellungen</TextLink>}
            />
          )
        }
      />
    </ListPage>
  );
}
