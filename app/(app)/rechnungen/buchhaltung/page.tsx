import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { AccountingMonthsContent } from '@/components/rechnungen/accounting-months-content';
import {
  AccountingMonthsSkeleton,
  AccountingSummarySkeleton,
} from '@/components/rechnungen/accounting-months-skeleton';
import { ACCOUNTING_MONTHS_HEAD } from '@/components/rechnungen/invoice-area';
import { ListPage } from '@/components/shared/list-page';
import { accountingSummary } from '@/lib/accounting/months';
import { readAccountingMonths, type AccountingMonths } from '@/lib/accounting/months-read';
import { logError } from '@/lib/logging';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';

async function Months({ data }: { data: Promise<AccountingMonths | null> }) {
  return <AccountingMonthsContent result={await data} />;
}

export default async function AccountingMonthsPage() {
  const { user, membership } = await resolvePageMembership();
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');

  const data = readAccountingMonths(user.id, membership.orgId).catch((error: unknown) => {
    logError('buchhaltung.read_failed', error);
    return null;
  });
  return (
    <ListPage
      title={ACCOUNTING_MONTHS_HEAD.title}
      nav={ACCOUNTING_MONTHS_HEAD.nav}
      summary={<Suspense fallback={<AccountingSummarySkeleton />}>{data.then(accountingSummary)}</Suspense>}
    >
      <Suspense fallback={<AccountingMonthsSkeleton />}>
        <Months data={data} />
      </Suspense>
    </ListPage>
  );
}
