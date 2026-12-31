import { Suspense } from 'react';
import { notFound, redirect } from 'next/navigation';
import {
  MaintenanceContractDocumentsSkeleton,
  MaintenanceContractPlansSkeleton,
  MaintenanceContractSkeleton,
} from '@/components/loading-states/maintenance-contract-skeleton';
import {
  MaintenanceContractContent,
  MaintenanceContractPlans,
} from '@/components/service/maintenance-contract-detail';
import { MaintenanceContractDocuments } from '@/components/service/maintenance-contract-documents';
import { maintenanceContractHref } from '@/lib/maintenance/contract-page';
import {
  getMaintenanceContractDetail,
  getMaintenanceContractFiles,
  getMaintenanceContractPlans,
} from '@/lib/maintenance/contract-reads';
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
  const contract = { coverageNumber, contractId: result.success ? result.detail.coverage.id : undefined };
  return (
    <MaintenanceContractContent
      key={coverageNumber}
      coverageNumber={coverageNumber}
      detail={result.success ? result.detail : null}
      plans={
        <Suspense key={page} fallback={<MaintenanceContractPlansSkeleton />}>
          <ContractPlans contract={contract} page={page} />
        </Suspense>
      }
      documents={
        <Suspense fallback={<MaintenanceContractDocumentsSkeleton />}>
          <ContractDocuments contract={contract} />
        </Suspense>
      }
    />
  );
}

/** Plans and files read the contract again. The id holds them to the one this render shows. */
type ContractReference = { coverageNumber: string; contractId: string | undefined };

async function ContractDocuments({ contract }: { contract: ContractReference }) {
  const result = await getMaintenanceContractFiles(contract);
  return (
    <MaintenanceContractDocuments
      coverageNumber={contract.coverageNumber}
      files={result.success ? result.files : null}
    />
  );
}

async function ContractPlans({ contract, page }: { contract: ContractReference; page: number }) {
  const result = await getMaintenanceContractPlans({ ...contract, page });
  if (!result.success) return <MaintenanceContractPlans planPage={null} />;
  if (result.planPage.page !== page)
    redirect(`${maintenanceContractHref(contract.coverageNumber)}?page=${result.planPage.page}`);
  return <MaintenanceContractPlans planPage={result.planPage} />;
}
