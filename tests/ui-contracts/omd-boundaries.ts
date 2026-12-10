import type { ActionResult } from '@/lib/action-result';
import type { OmdPartOutcome } from '@/lib/inventory/omd-schemas';

// The OMD price fetch asks a wholesaler from the server only; no contract
// reaches one, so every fetch is refused here.

const refused = { success: false, error: 'connection_unavailable' } as const;

export async function fetchOmdArticlePrice(): Promise<
  ActionResult<{ importId: string; surcharged: string[] }>
> {
  return refused;
}

export async function startOmdPriceRefresh(): Promise<ActionResult<{ importId: string; articles: number }>> {
  return refused;
}

export async function fetchOmdPriceRefreshPart(): Promise<ActionResult<{ outcome: OmdPartOutcome }>> {
  return refused;
}
