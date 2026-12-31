import { standbyRuleGroup } from '@/components/settings/standby-rule-card';
import { FormGroupBody } from '@/components/shared/form-body';
import { STANDBY_RULE, STANDBY_RULE_ORGANIZATION } from '../standby-rule-fixture';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <ContractPage>
    <FormGroupBody
      {...standbyRuleGroup({
        settings: STANDBY_RULE,
        organizationId: STANDBY_RULE_ORGANIZATION,
        canEdit: false,
      })}
      primary={false}
    />
  </ContractPage>,
);
