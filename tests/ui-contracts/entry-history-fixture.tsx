import { EntryHistory } from '@/components/zeiterfassung/entry-history';
import { HistoryColumns } from '@/components/zeiterfassung/entry-history-skeleton';
import { TimeCorrectionRequests } from '@/components/zeiterfassung/time-correction-requests';

export function EntryHistoryFixture() {
  const organizationId = 'contract-organization';
  const office = window.uiContractFixture !== 'entry-history-employee';
  const entries = (
    <EntryHistory
      organizationId={organizationId}
      showDirectEntryChanges={window.uiContractFixture === 'entry-history-buero'}
    />
  );
  if (!window.correctionHistory) return entries;
  return (
    <div data-field-worker={office ? undefined : ''}>
      <HistoryColumns
        office={office}
        corrections={<TimeCorrectionRequests organizationId={organizationId} mode="history" />}
      >
        {entries}
      </HistoryColumns>
    </div>
  );
}
