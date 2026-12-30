import { EntryHistory } from '@/components/zeiterfassung/entry-history';
import { HistoryColumns, HistoryLoading } from '@/components/zeiterfassung/entry-history-skeleton';
import { TimeCorrectionRequests } from '@/components/zeiterfassung/time-correction-requests';
import {
  EntryHistory as LazyEntryHistory,
  SectionPlaceholder,
} from '@/components/zeiterfassung/zeiterfassung-lazy-sections';

export function EntryHistoryFixture() {
  const organizationId = 'contract-organization';
  const office = window.uiContractFixture !== 'entry-history-employee';
  const props = {
    organizationId,
    showDirectEntryChanges: window.uiContractFixture === 'entry-history-buero',
  };
  const entries = window.holdApprovalDownloads ? (
    <SectionPlaceholder value={<HistoryLoading office={office} />}>
      <LazyEntryHistory {...props} />
    </SectionPlaceholder>
  ) : (
    <EntryHistory {...props} />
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
