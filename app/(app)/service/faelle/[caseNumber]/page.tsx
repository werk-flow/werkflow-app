import { RecordPage } from '@/components/shared/record-page';
import { casePath } from '@/components/service/service-case-record';
import { notFound, redirect } from 'next/navigation';

import { ServiceCaseDetailContent } from '@/components/service/service-case-detail-content';
import { getServiceCaseDetailByNumber } from '@/lib/service-cases/actions';
import { getServiceCaseDocuments } from '@/lib/documents/actions';

export default async function ServiceCasePage({ params }: { params: Promise<{ caseNumber: string }> }) {
  const { caseNumber } = await params;
  const result = await getServiceCaseDetailByNumber(decodeURIComponent(caseNumber));
  if (!result.success) {
    if (result.error === 'service_case_not_found') notFound();
    if (result.error === 'not_authorized') redirect('/auftraege');
    if (['not_authenticated', 'no_active_org', 'not_a_member'].includes(result.error)) redirect('/login');
    return (
      <RecordPage
        back={casePath.back}
        crumbs={casePath.crumbs}
        variant="standard"
        number={decodeURIComponent(caseNumber)}
        fallback="Servicefall"
        state={{
          kind: 'failed',
          message: 'Der Servicefall konnte nicht geladen werden',
          detail: 'Versuche es erneut oder geh zurück zu den Servicefällen.',
        }}
      />
    );
  }
  const documentsResult = await getServiceCaseDocuments(result.workspace.serviceCase.id);
  return (
    <ServiceCaseDetailContent
      initial={result.workspace}
      documents={documentsResult.success ? documentsResult.documents : []}
      documentsLoadFailed={!documentsResult.success}
    />
  );
}
