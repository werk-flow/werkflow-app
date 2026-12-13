import { takeOverIdsBasketInputSchema, type TakeOverIdsBasketFailure } from '@/lib/ids/basket-schemas';
import type { ActionResult } from '@/lib/action-result';

// The takeover screen's actions, router and realtime as this contract's
// stand-ins: input the real action's schema refuses is invalid; otherwise the
// database refuses the takeover at basket line 1, the way take_over_ids_basket
// names a line whose article no longer fits its unit. A refresh reads the
// basket the fixture names as the server's next answer.

export async function takeOverIdsBasket(
  input: unknown,
): Promise<{ success: true; orderId: string } | TakeOverIdsBasketFailure> {
  // The real action's schema first: a proposal sent without its article never reaches the database.
  if (!takeOverIdsBasketInputSchema.safeParse(input).success)
    return { success: false, error: 'invalid_input' };
  return { success: false, error: 'unit_changed', position: 1 };
}

export async function discardIdsBasket(): Promise<ActionResult> {
  return { success: false, error: 'basket_closed' };
}

declare global {
  interface Window {
    /** The fixture's read of the basket after a refresh; set by the OMD lookup fixture. */
    uiContractIdsBasketRefresh?: (() => void) | undefined;
    /** Renders the lookup basket again as a page read with this login read would. */
    uiContractIdsBasketLoginRead?: ((status: 'offered' | 'failed') => void) | undefined;
  }
}

export function useRouter() {
  return {
    refresh() {
      window.uiContractIdsBasketRefresh?.();
    },
    push() {},
    replace() {},
    back() {},
    forward() {},
    prefetch() {},
  };
}

export function useRealtimeRouterRefresh(): void {}
