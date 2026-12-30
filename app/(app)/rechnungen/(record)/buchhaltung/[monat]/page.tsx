import { formatBerlin } from '@/lib/utils';
import { endedAccountingMonth } from '@/lib/accounting/month-preview';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { MonthRecord } from '@/components/rechnungen/month-record';
import { MonthPageSkeleton } from '@/components/rechnungen/month-skeleton';
import { readAccountingMonth } from '@/lib/accounting/month-read';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';

async function AccountingMonthContent({ organizationId, month }: { organizationId: string; month: string }) {
  const result = await readAccountingMonth(organizationId, month);
  if (result === 'not_authorized') redirect('/dashboard');
  if (result === 'invalid') notFound();
  return <MonthRecord key={organizationId + month} month={month} result={result} />;
}

export default async function AccountingMonthPage({ params }: { params: Promise<{ monat: string }> }) {
  const { membership } = await resolvePageMembership();
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');
  const { monat } = await params;
  if (!endedAccountingMonth(monat, getBusinessTodayIso())) notFound();
  return (
    <Suspense fallback={<MonthPageSkeleton title={formatBerlin(monat + '-01', 'monthYear')} />}>
      <AccountingMonthContent organizationId={membership.orgId} month={monat} />
    </Suspense>
  );
}
