import { useState } from 'react';
import { MissingTimeAccountsCard } from '@/components/zeiterfassung/time-account-opening-form';
import { useRouteProps } from './route-props';

const readOpeningSettings = () => ({
  missingAccounts: structuredClone(window.uiContractMissingAccounts),
  suggestedStartDate: window.uiContractSuggestedStart,
});

export function TimeAccountBulkOpeningHost({ empty }: { empty: boolean }): React.JSX.Element {
  const { missingAccounts: pending, suggestedStartDate } = useRouteProps(readOpeningSettings);
  const missingAccounts = empty ? [] : pending;
  const [employees] = useState(missingAccounts);
  const accounts = employees
    .filter(
      (employee) => !missingAccounts.some((item) => item.employeeRecordId === employee.employeeRecordId),
    )
    .map(({ employeeRecordId, employeeName }) => ({
      id: employeeRecordId,
      employeeRecordId,
      employeeName,
      currentBalanceMinutes: 0,
      version: 1,
      openedOn: suggestedStartDate,
      canCorrectOpenedOn: true,
      openingCorrections: [],
    }));
  return (
    <MissingTimeAccountsCard
      settings={{
        openAccountCount: accounts.length,
        employeeCount: employees.length,
        missingAccounts,
        accounts,
        suggestedStartDate,
      }}
      today="2026-11-02"
    />
  );
}
