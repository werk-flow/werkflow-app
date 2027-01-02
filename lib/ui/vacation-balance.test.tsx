import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { OwnVacationBalanceSummary } from '@/components/zeiterfassung/vacation-section-balance';
import { VacationApprovalList } from '@/components/zeiterfassung/vacation-approvals-list';
import type { VacationRequestListItem } from '@/lib/vacation/actions';

const saturday: VacationRequestListItem = {
  id: 'saturday',
  organizationId: 'company',
  employeeRecordId: 'employee',
  requestedBy: 'person',
  startDate: '2027-01-02',
  endDate: '2027-01-02',
  dayPortion: 'full',
  status: 'pending',
  totalDays: 0,
  comment: null,
  decidedBy: null,
  decidedAt: null,
  decisionComment: null,
  cancelledBy: null,
  cancelledAt: null,
  cancellationReason: null,
  approvedDaysByYear: null,
  createdAt: '2027-01-02T10:00:00Z',
  updatedAt: '2027-01-02T10:00:00Z',
};

const balance = { year: 2027, entitlementDays: 27, remainingDays: 27, takenDays: 0, pendingDays: 0 };

test('a pending Saturday stays open even when it consumes no vacation', () => {
  const overview = {
    employeeRecordId: saturday.employeeRecordId,
    year: balance.year,
    businessDate: saturday.startDate,
    balance,
    plannedDays: 0,
    requests: [saturday, { ...saturday, id: 'old', status: 'withdrawn' as const }],
  };
  const summary = renderToStaticMarkup(
    <OwnVacationBalanceSummary overview={overview} balance={balance} setShowRequestDialog={() => {}} />,
  );
  expect(summary).toContain('1 Antrag offen');
  expect(summary).not.toContain('Keine offenen Anträge');
});

test('the approval balance names the entitlement unit once, including a single day', () => {
  for (const [entitlementDays, remainingDays, label] of [
    [27, 27, '27 von 27 Tagen'],
    [1, 0.5, '0,5 von 1 Tag'],
  ] as const) {
    const item = {
      request: saturday,
      totalDays: 0,
      personName: 'Max Muster',
      balance: { ...balance, entitlementDays, remainingDays },
      hasEntitlement: true,
      hasAbsenceOverlap: false,
      assignedJobsInRange: [],
    };
    const list = renderToStaticMarkup(
      <VacationApprovalList
        items={[item]}
        busy={{ isBusy: () => false }}
        setReasonDialog={() => {}}
        pending={{ requests: [item], plansWork: false, approve: async () => {} }}
      />,
    );
    expect(list).toContain(`Resturlaub 2027: ${label}`);
  }
});
