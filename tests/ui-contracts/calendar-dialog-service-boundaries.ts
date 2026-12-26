import { useOrganization as useCalendarOrganization } from './calendar-service-boundaries';
import { holdWrite, unexpectedWrite } from './held-write-boundary';

declare global {
  interface Window {
    calendarOfficeRole?: 'admin' | 'buero';
    holdCalendarMembers?: boolean;
    answerCalendarMembers?: (success: boolean) => void;
  }
}

export function useOrganization() {
  return { ...useCalendarOrganization(), activeOrg: { role: window.calendarOfficeRole ?? 'admin' } };
}

export async function readInBackground() {
  if (!window.holdCalendarMembers) return { success: true, members: [] };
  return new Promise((resolve) => {
    window.answerCalendarMembers = (success) => resolve({ success, members: [] });
  });
}

async function answer(kind: string, input: unknown) {
  const error = await holdWrite(kind, input);
  return error ? { success: false, error } : { success: true };
}

export const recordCustomerCommitment = (input: unknown) => answer('commitment', input);
export const withdrawCustomerCommitment = (id: string, reason: string) => answer('withdraw', { id, reason });
export const cancelDispatch = (id: string, reason: string) => answer('cancel', { id, reason });
export const resolveDispatchChallenge = (id: string, reason: string) => answer('resolve', { id, reason });
export const issueDispatch = unexpectedWrite;
