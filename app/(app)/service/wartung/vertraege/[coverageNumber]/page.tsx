import { Suspense } from 'react';
import { notFound, redirect } from 'next/navigation';
import { MaintenanceContractSkeleton } from '@/components/loading-states/maintenance-contract-skeleton';
import { MaintenanceContractContent } from '@/components/service/maintenance-contract-detail';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { getMaintenanceContractDetail } from '@/lib/maintenance/contract-reads';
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
  const result = await getMaintenanceContractDetail({
    coverageNumber,
    page: parseListPage(typeof query.page === 'string' ? query.page : undefined),
  });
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
  return <MaintenanceContractContent key={result.detail.coverage.id} detail={result.detail} />;
}
