import type { TakeOverIdsBasketFailure } from '@/lib/ids/basket-schemas';
import type { ActionResult } from '@/lib/action-result';

// The takeover screen's actions, router and realtime as this contract's
// stand-ins: the database refuses the takeover at basket line 1, the way
// take_over_ids_basket names a line whose article no longer fits its unit.

export async function takeOverIdsBasket(): Promise<
  { success: true; orderId: string } | TakeOverIdsBasketFailure
> {
  return { success: false, error: 'unit_changed', position: 1 };
}

export async function discardIdsBasket(): Promise<ActionResult> {
  return { success: false, error: 'basket_closed' };
}

export function useRouter() {
  return { refresh() {}, push() {}, replace() {}, back() {}, forward() {}, prefetch() {} };
}

export function useRealtimeRouterRefresh(): void {}
