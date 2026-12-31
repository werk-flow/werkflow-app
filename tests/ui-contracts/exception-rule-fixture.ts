import { describePolicyVersions } from '@/lib/time-accounts/policy-versions';
import { payrollCodesByKey } from '@/lib/time-accounts/payroll-mapping';
import type { TimeAccountSettingsData } from '@/lib/time-accounts/queries';

/** The organization's rule and one exception, so each person's row has a single rule button. */
const versions = describePolicyVersions([{ version: 1, effective_from: '2026-09-01' }], '2026-11-02');

export const ONE_EXCEPTION_RULE: TimeAccountSettingsData = {
  policies: [
    { id: 'contract-rule', name: 'Organisationsregel', isDefault: true, version: 1, versions },
    { id: 'contract-exception', name: 'Teilzeit', isDefault: false, version: 1, versions },
  ],
  employeeCount: 1,
  openAccountCount: 1,
  payrollMapping: null,
  payrollCodes: payrollCodesByKey(null),
  suggestedStartDate: '2026-09-01',
  missingAccounts: [],
  employees: [
    { employeeRecordId: 'contract-worker-record', employeeName: 'Kevin Kontrakt', assignedPolicyId: null },
  ],
  accounts: [],
  pendingAdjustments: [],
};
