import { TimeAccountList } from '@/components/zeiterfassung/time-account-list';
import { useRouteProps } from './route-props';

const readTimeAccounts = () => structuredClone(window.uiContractTimeAccounts);

export function TimeAccountListHost({ isAdmin }: { isAdmin: boolean }): React.JSX.Element {
  const accounts = useRouteProps(readTimeAccounts);
  return (
    <TimeAccountList
      accounts={accounts}
      today="2026-11-02"
      suggestedStartDate="2026-09-01"
      isAdmin={isAdmin}
    />
  );
}
