// Isolated stand-in for `@/lib/members/actions` in the member role contract:
// the menus get their role change as a prop, and removal is not under test.
import type { RemoveMemberResult } from '@/lib/members/actions';

export async function removeMember(): Promise<RemoveMemberResult> {
  return { success: false, error: 'unexpected_error' };
}

export {
  unexpectedWrite as updateMemberRole,
  unexpectedWrite as createPersonnelRecord,
  unexpectedWrite as sendPersonnelInvite,
  unexpectedWrite as sendOrgInvite,
  unexpectedWrite as cancelInvite,
  unexpectedWrite as deleteInvite,
} from './held-write-boundary';
export function useSuggestedRecordNumber() {}
export function useRealtimeRouterRefresh() {
  return () => undefined;
}
export function useAttentionCounts() {
  return { approvalsCount: 2 };
}
export function useMemberStatus() {
  return {
    statusMap: window.directoryContract.statusMap,
    isLoading: false,
    isStale: false,
    error: null,
    refetch: async () => {},
  };
}
