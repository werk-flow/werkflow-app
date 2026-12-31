import { useState } from 'react';
import { AreaForm } from '@/components/shared/area-form';
import { TimeAccountSettingsPlaceholder } from '@/components/loading-states/time-account-settings-skeleton';
import { SETTINGS_DESCRIPTION } from '@/components/zeiterfassung/time-account-settings-copy';
import { ContractPathname } from './service-boundaries';
import { holdWrite } from './held-write-boundary';
import { TimeAccountSettingsContent } from '@/components/zeiterfassung/time-account-settings';
import { TimeAreaFrame, TimeAreaTabs } from '@/components/zeiterfassung/time-area-frame';
import { ONE_EXCEPTION_RULE } from './exception-rule-fixture';

export function RulesHost({ isAdmin, loading = false }: { isAdmin: boolean; loading?: boolean }) {
  const office = { isAdmin, canProposeAdjustments: true, canManage: true, managementReadFailed: false };
  const [access, setAccess] = useState(() => Promise.resolve(office));
  const [path, setPath] = useState('/zeiterfassung/zeitkonto');
  return (
    <ContractPathname value={path}>
      <div
        onClickCapture={(event) => {
          if (!(event.target instanceof HTMLAnchorElement)) return;
          event.preventDefault();
          setPath(event.target.pathname);
          setAccess(holdWrite('access', null).then(() => ({ ...office, canManage: false })));
        }}
      >
        <TimeAreaFrame nav={<TimeAreaTabs access={access} />}>
          {loading ? (
            <TimeAccountSettingsPlaceholder admin={isAdmin} />
          ) : (
            <AreaForm description={SETTINGS_DESCRIPTION}>
              <TimeAccountSettingsContent
                access={office}
                settings={{ ...ONE_EXCEPTION_RULE, accounts: window.uiContractTimeAccounts }}
              />
            </AreaForm>
          )}
        </TimeAreaFrame>
      </div>
    </ContractPathname>
  );
}
