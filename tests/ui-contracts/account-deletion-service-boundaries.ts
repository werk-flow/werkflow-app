// Isolated stand-in for `@/lib/account-deletion/actions`: „Konto löschen“
// reads its state as route props, a write waits in the write gate until the
// spec answers it, and the route render its response carries waits until the
// spec releases it.
import type { AccountDeletionState } from '@/lib/account-deletion/own-state';
import { holdWrite } from './held-write-boundary';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';

declare global {
  interface Window {
    uiContractAccountDeletion: AccountDeletionState | 'load_failed';
    /** Delivers the held route render; null while none waits. */
    uiContractAccountDeletionReleaseRefresh: (() => void) | null;
  }
}

window.uiContractAccountDeletion = { kind: 'member', requestedAt: null };
window.uiContractAccountDeletionReleaseRefresh = null;

type Result = { success: true } | { success: false; error: string };

async function hold(kind: string, organizationId: string, requestedAt: string | null): Promise<Result> {
  const refusal = await holdWrite(kind, organizationId);
  if (refusal !== null) return { success: false, error: refusal };
  window.uiContractAccountDeletion = { kind: 'member', requestedAt };
  window.uiContractAccountDeletionReleaseRefresh = () => {
    window.uiContractAccountDeletionReleaseRefresh = null;
    window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
  };
  return { success: true };
}

export async function requestAccountDeletion(organizationId: string): Promise<Result> {
  return hold('request-account-deletion', organizationId, '2026-12-23T09:00:00.000Z');
}

export async function withdrawAccountDeletionRequest(organizationId: string): Promise<Result> {
  return hold('withdraw-account-deletion', organizationId, null);
}
