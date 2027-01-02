import type { WholesalerAccessFlag } from '@/lib/wholesaler-access/connection-input';
import { answerReads } from './background-read-boundaries';

// „Im Shop bestellen“ reads its wholesaler choices in the background and the
// caller's role from the organization; both are this contract's stand-ins. The
// shop itself opens through a native form post the spec intercepts.

type IdsShopContract = {
  role: 'admin' | 'buero';
  /** The background read's answer: the wholesalers, a refusal, or no answer yet. */
  choices: WholesalerAccessFlag[] | 'failed' | 'held';
};

declare global {
  interface Window {
    uiContractIdsShop: IdsShopContract;
    releaseShop?: (result: WholesalerAccessFlag[] | 'failed') => void;
  }
}

function initializeIdsShopBoundary(): void {
  window.uiContractIdsShop = { role: 'admin', choices: [] };
}

/** `@/components/organization/organization-context`, for the shop dialog. */
export function useOrganization(): { activeOrgId: string; activeOrg: { role: 'admin' | 'buero' } } {
  return { activeOrgId: 'org-ids-shop', activeOrg: { role: window.uiContractIdsShop.role } };
}

/** The `shop-choices` background read. */
function readShopChoicesContract(signal?: AbortSignal): Promise<unknown> {
  const { choices } = window.uiContractIdsShop;
  if (choices === 'held') {
    return new Promise((resolve, reject) => {
      window.releaseShop = (wholesalers) =>
        resolve(
          wholesalers === 'failed'
            ? { success: false, error: 'load_failed' }
            : { success: true, wholesalers },
        );
      signal?.addEventListener('abort', () => reject(signal.reason));
    });
  }
  if (choices === 'failed') return Promise.resolve({ success: false, error: 'load_failed' });
  return Promise.resolve({ success: true, wholesalers: choices });
}

initializeIdsShopBoundary();

answerReads({
  'shop-choices': (_input, signal) => readShopChoicesContract(signal),
});
