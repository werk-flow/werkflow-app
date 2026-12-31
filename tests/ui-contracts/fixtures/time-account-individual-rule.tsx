import { EmployeeTimePolicyAssignments } from '@/components/zeiterfassung/time-account-settings-sections';
import { ONE_EXCEPTION_RULE } from '../exception-rule-fixture';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <ContractPage>
    <EmployeeTimePolicyAssignments settings={ONE_EXCEPTION_RULE} today="2026-11-02" />
  </ContractPage>,
);
