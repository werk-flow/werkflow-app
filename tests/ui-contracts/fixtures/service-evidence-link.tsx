import { useState } from 'react';
import { ServiceCaseEvidenceLink } from '@/components/service/service-case-evidence-link';
import type { ServiceCaseDetail } from '@/lib/service-cases/types';
import { readServiceEvidenceContract, serviceEvidenceOptions } from '../service-evidence-boundaries';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

/** The service-case detail around the evidence link: its live read is the boundary state. */
function ServiceEvidenceHost(): React.JSX.Element {
  const [evidence, setEvidence] = useState<ServiceCaseDetail['evidence']>([]);
  return (
    <ServiceCaseEvidenceLink
      serviceCase={{ id: 'contract-service-case', version: 1, jobId: 'contract-job', evidence }}
      options={serviceEvidenceOptions.filter(
        (option) => !evidence.some((item) => item.revisionId === option.revisionId),
      )}
      isStale={false}
      invalidate={() => undefined}
      refresh={async () => setEvidence(readServiceEvidenceContract())}
    />
  );
}

mountFixture(
  <ContractPage>
    <ServiceEvidenceHost />
  </ContractPage>,
);
