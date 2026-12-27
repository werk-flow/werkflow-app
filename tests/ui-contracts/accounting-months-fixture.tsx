import { useEffect, useState } from 'react';
import { AccountingMonthsContent } from '@/components/rechnungen/accounting-months-content';
import {
  AccountingMonthsPageSkeleton,
  AccountingSummary,
} from '@/components/rechnungen/accounting-months-skeleton';
import { ACCOUNTING_MONTHS_HEAD } from '@/components/rechnungen/invoice-area';
import { ListPage } from '@/components/shared/list-page';
import { BannerProvider } from '@/components/ui/banner';
import { accountingSummary } from '@/lib/accounting/months';
import type { AccountingMonth, AccountingMonths } from '@/lib/accounting/months-read';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';
import { ContractPathname } from './service-boundaries';

const closed = {
  month: '2026-10-01',
  state_at: '2026-12-15T23:30:00Z',
  document_count: 18,
  sum_cents: 3986500,
  replaces_number: null,
};
const rows: AccountingMonth[] = [
  { month: '2026-11-01', state: 'open', finding_count: 3, document_count: 21, sum_cents: 4704640 },
  { ...closed, state: 'handed_over', export_id: 'third', number: 3, replaces_number: 2 },
  { ...closed, state: 'replaced', export_id: 'second', number: 2, state_at: '2026-12-15T11:00:00Z' },
  {
    ...closed,
    month: '2026-09-01',
    state: 'accepted',
    export_id: 'first',
    number: 1,
    document_count: 14,
    sum_cents: 2851240,
    state_at: '2026-10-09T08:00:00Z',
  },
];

declare global {
  interface Window {
    accountingMonths: AccountingMonths | null | 'loading';
  }
}

window.accountingMonths = { kind: 'months', rows };

export function AccountingMonthsFixture() {
  const [result, setResult] = useState(window.accountingMonths);
  useEffect(() => {
    const reload = () => setResult(window.accountingMonths);
    window.addEventListener(ROUTE_REFRESH_EVENT, reload);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, reload);
  }, []);
  return (
    <BannerProvider>
      <ContractPathname value="/rechnungen/buchhaltung">
        <main className="h-dvh overflow-hidden bg-background">
          {result === 'loading' ? (
            <AccountingMonthsPageSkeleton />
          ) : (
            <ListPage
              {...ACCOUNTING_MONTHS_HEAD}
              summary={<AccountingSummary>{accountingSummary(result)}</AccountingSummary>}
            >
              <AccountingMonthsContent result={result} />
            </ListPage>
          )}
        </main>
      </ContractPathname>
    </BannerProvider>
  );
}
