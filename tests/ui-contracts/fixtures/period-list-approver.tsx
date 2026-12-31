import { TimePeriodsFixture } from '../time-overview-fixture';
import { ContractPathname } from '../service-boundaries';
import { TimeAreaFrame } from '@/components/zeiterfassung/time-area-frame';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <ContractPage>
    <ContractPathname value="/zeiterfassung/perioden">
      <TimeAreaFrame nav={null}>
        <TimePeriodsFixture loading={false} isOffice={false} />
      </TimeAreaFrame>
    </ContractPathname>
  </ContractPage>,
);
