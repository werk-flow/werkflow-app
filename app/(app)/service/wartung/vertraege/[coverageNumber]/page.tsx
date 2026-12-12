import { Suspense } from '@/components/shared/mount-boundary';

import { notFound, redirect } from 'next/navigation';
import {
  MaintenanceContractSkeleton,
  MaintenanceContractPlansSkeleton,
} from '@/components/loading-states/maintenance-contract-skeleton';
import {
  MaintenanceContractContent,
  MaintenanceContractPlans,
} from '@/components/service/maintenance-contract-detail';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { maintenanceContractHref } from '@/lib/maintenance/contract-page';
import { getMaintenanceContractDetail, getMaintenanceContractPlans } from '@/lib/maintenance/contract-reads';
import { parseListPage } from '@/lib/ui/list-pagination';

type Props = {
  params: Promise<{ coverageNumber: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default function MaintenanceContractPage(props: Props) {
  return (
    <Suspense fallback={<MaintenanceContractSkeleton />}>
      <ContractDetail {...props} />
    </Suspense>
  );
}

async function ContractDetail({ params, searchParams }: Props) {
  const [{ coverageNumber }, query] = await Promise.all([params, searchParams]);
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
    return (
      <RegionLoadError title="Der Wartungsvertrag konnte nicht geladen werden">
        Versuche es erneut.
      </RegionLoadError>
    );
  }
  return (
    <MaintenanceContractContent key={result.detail.coverage.id} detail={result.detail}>
      <Suspense key={page} fallback={<MaintenanceContractPlansSkeleton />}>
        <ContractPlans coverageNumber={coverageNumber} page={page} />
      </Suspense>
    </MaintenanceContractContent>
  );
}

async function ContractPlans({ coverageNumber, page }: { coverageNumber: string; page: number }) {
  const result = await getMaintenanceContractPlans({ coverageNumber, page });
  if (!result.success)
    return (
      <RegionLoadError title="Die Wartungspläne konnten nicht geladen werden">
        Versuche es erneut.
      </RegionLoadError>
    );
  if (result.planPage.page !== page)
    redirect(`${maintenanceContractHref(coverageNumber)}?page=${result.planPage.page}`);
  return <MaintenanceContractPlans planPage={result.planPage} />;
}
