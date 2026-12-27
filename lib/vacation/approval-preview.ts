import type { ApproverVacationRequest } from './actions';

type OpenRequest = {
  request: Pick<ApproverVacationRequest['request'], 'id' | 'employeeRecordId' | 'startDate' | 'endDate'>;
};

/** A preview for one decision. Use the complete read: an optimistic removal is still an open request. */
export function remainingAfterApproval(
  item: OpenRequest & Pick<ApproverVacationRequest, 'balance' | 'totalDays' | 'hasEntitlement'>,
  pending: readonly OpenRequest[],
): number | null {
  const { request, balance, totalDays } = item;
  if (!item.hasEntitlement || balance?.entitlementDays == null || balance.remainingDays === null) return null;
  const year = String(balance.year);
  if (request.startDate.slice(0, 4) !== year || request.endDate.slice(0, 4) !== year) return null;
  const anotherOpen = pending.some(
    ({ request: other }) =>
      other.id !== request.id &&
      other.employeeRecordId === request.employeeRecordId &&
      other.startDate <= `${year}-12-31` &&
      other.endDate >= `${year}-01-01`,
  );
  return anotherOpen ? null : balance.remainingDays - totalDays;
}
