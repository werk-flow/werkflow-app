import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { EquipmentDetailContent } from '@/components/service/equipment-detail-content';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <ContractPage>
    <RealtimeProvider>
      <EquipmentDetailContent
        initial={window.uiContractEquipment}
        documents={[]}
        documentsLoadFailed={false}
        openFindings={window.equipmentFindingsFailed ? null : []}
      />
    </RealtimeProvider>
  </ContractPage>,
);
