import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { AccountingMonthsContent } from '@/components/rechnungen/accounting-months-content';
import { AccountingMonthsPageSkeleton } from '@/components/rechnungen/accounting-months-skeleton';
import { readAccountingMonths } from '@/lib/accounting/months-read';
import { logError } from '@/lib/logging';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';

async function Months({ actorId, organizationId }: { actorId: string; organizationId: string }) {
  const result = await readAccountingMonths(actorId, organizationId).catch((error: unknown) => {
    logError('buchhaltung.read_failed', error);
    return null;
  });
  return <AccountingMonthsContent key={organizationId} result={result} />;
}

export default async function AccountingMonthsPage() {
  const { user, membership } = await resolvePageMembership();
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');

  return (
    <Suspense fallback={<AccountingMonthsPageSkeleton />}>
      <Months actorId={user.id} organizationId={membership.orgId} />
    </Suspense>
  );
}
