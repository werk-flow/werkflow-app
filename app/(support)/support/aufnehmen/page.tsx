import { Suspense } from 'react';
import { notFound } from 'next/navigation';

import { SupportFilingPageSkeleton } from '@/components/loading-states/support-page-skeletons';
import { FormLayout } from '@/components/shared/form-layout';
import { FILING_PAGE } from '@/components/support/report-labels';
import { SupportFilingForm } from '@/components/support/support-filing-form';
import { listSupportFilingOptions } from '@/lib/problem-reports/support-actions';
import { isSupportRefusal } from '@/lib/problem-reports/support-messages';
import { isUuid } from '@/lib/validation/uuid';

type FilingSearchParams = Promise<Record<string, string | string[] | undefined>>;

// The organizations, and the members of the one the address names, read per
// request through their action, which admits the caller as support itself.
async function FilingData({ searchParams }: { searchParams: FilingSearchParams }) {
  const { organisation } = await searchParams;
  const organizationId = typeof organisation === 'string' && isUuid(organisation) ? organisation : null;
  const result = await listSupportFilingOptions(organizationId);
  if (!result.success) {
    if (isSupportRefusal(result.error)) notFound();
    return (
      <FormLayout
        header={FILING_PAGE.header}
        state={{ kind: 'failed', message: 'Die Organisationen konnten nicht geladen werden' }}
      />
    );
  }
  const known = result.options.organizations.some((organization) => organization.id === organizationId);
  return <SupportFilingForm options={result.options} organizationId={known ? organizationId : null} />;
}

export default function SupportFilingPage({ searchParams }: { searchParams: FilingSearchParams }) {
  return (
    <Suspense fallback={<SupportFilingPageSkeleton />}>
      <FilingData searchParams={searchParams} />
    </Suspense>
  );
}
