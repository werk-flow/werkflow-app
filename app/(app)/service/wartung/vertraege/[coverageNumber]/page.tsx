import { Suspense } from 'react';
import { notFound, redirect } from 'next/navigation';
import {
  MaintenanceContractPlansSkeleton,
  MaintenanceContractSkeleton,
} from '@/components/loading-states/maintenance-contract-skeleton';
import {
  MaintenanceContractContent,
  MaintenanceContractPlans,
} from '@/components/service/maintenance-contract-detail';
import { maintenanceContractHref } from '@/lib/maintenance/contract-page';
import { getMaintenanceContractDetail, getMaintenanceContractPlans } from '@/lib/maintenance/contract-reads';
import { parseListPage } from '@/lib/ui/list-pagination';

type Props = {
  params: Promise<{ coverageNumber: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default function MaintenanceContractPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<MaintenanceContractSkeleton />}>
      <ContractDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ContractDetail({ params, searchParams }: Props) {
  const [route, query] = await Promise.all([params, searchParams]);
  const coverageNumber = decodeURIComponent(route.coverageNumber);
  const page = parseListPage(typeof query.page === 'string' ? query.page : undefined);
  const result = await getMaintenanceContractDetail({ coverageNumber, page });
  if (!result.success) {
    if (
      result.error === 'not_authorized' ||
      result.error === 'maintenance_coverage_not_found' ||
      result.error === 'invalid_input'
    )
      notFound();
    if (result.error === 'not_authenticated') redirect('/login');
  }
  return (
    <MaintenanceContractContent
      key={coverageNumber}
      coverageNumber={coverageNumber}
      detail={result.success ? result.detail : null}
      plans={
        <Suspense key={page} fallback={<MaintenanceContractPlansSkeleton />}>
          <ContractPlans coverageNumber={coverageNumber} page={page} />
        </Suspense>
      }
    />
  );
}

async function ContractPlans({ coverageNumber, page }: { coverageNumber: string; page: number }) {
  const result = await getMaintenanceContractPlans({ coverageNumber, page });
  if (!result.success) return <MaintenanceContractPlans planPage={null} />;
  if (result.planPage.page !== page)
    redirect(`${maintenanceContractHref(coverageNumber)}?page=${result.planPage.page}`);
  return <MaintenanceContractPlans planPage={result.planPage} />;
}
