import { isDatevDate } from '@/lib/datev/format';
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

import { HandoverRecord } from '@/components/rechnungen/handover-record';
import { HandoverPageSkeleton } from '@/components/rechnungen/handover-skeleton';
import { readAccountingHandover } from '@/lib/accounting/handover-read';
import { isUuid } from '@/lib/validation/uuid';

type BatchTarget = { organizationId: string; month: string; exportId: string };
async function AccountingHandoverContent({ organizationId, month, exportId }: BatchTarget) {
  const result = await readAccountingHandover(organizationId, month, exportId);
  if (result === 'not_authorized') redirect('/dashboard');
  if (result === 'invalid') notFound();
  return (
    <HandoverRecord
      key={organizationId + exportId}
      organizationId={organizationId}
      month={month}
      result={result}
    />
  );
}

async function AccountingMonthContent({ organizationId, month }: { organizationId: string; month: string }) {
  const result = await readAccountingMonth(organizationId, month);
  if (result === 'not_authorized') redirect('/dashboard');
  if (result === 'invalid') notFound();
  return <MonthRecord key={organizationId + month} month={month} result={result} />;
}

export default async function AccountingMonthPage({
  params,
  searchParams,
}: {
  params: Promise<{ monat: string }>;
  searchParams?: Promise<{ stapel?: string | string[]; korrektur?: string | string[] }>;
}) {
  const { membership } = await resolvePageMembership();
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');
  const { monat } = await params;
  const { stapel, korrektur } = (await searchParams) ?? {};
  if (stapel !== undefined) {
    if (!isDatevDate(monat + '-01')) notFound();
    if (typeof stapel !== 'string' || !isUuid(stapel)) notFound();
    const exportId = stapel.toLowerCase();
    return (
      <Suspense
        key={exportId}
        fallback={
          <HandoverPageSkeleton review={korrektur === '1'} title={formatBerlin(monat + '-01', 'monthYear')} />
        }
      >
        <AccountingHandoverContent organizationId={membership.orgId} month={monat} exportId={exportId} />
      </Suspense>
    );
  }
  if (!endedAccountingMonth(monat, getBusinessTodayIso())) notFound();
  return (
    <Suspense fallback={<MonthPageSkeleton title={formatBerlin(monat + '-01', 'monthYear')} />}>
      <AccountingMonthContent organizationId={membership.orgId} month={monat} />
    </Suspense>
  );
}
