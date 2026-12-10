import type { ActionResult } from '@/lib/action-result';
import type { OmdPartOutcome } from '@/lib/inventory/omd-schemas';

// The OMD price fetch asks a wholesaler from the server only; no contract
// reaches one. Every fetch is refused here, unless a test lets the stand
// answer: then each article is staged in a draft batch, whose preview and
// confirm are the wholesaler import's stand-ins (./wholesaler-import-boundaries.tsx).

type OmdContract = {
  /** Whether the fetches answer instead of refusing. */
  answers: boolean;
  /** Keeps the article fetch waiting until `release` is called. */
  held: boolean;
  release: (() => void) | null;
};

declare global {
  interface Window {
    uiContractOmd: OmdContract;
  }
}

export function initializeOmdBoundary(): void {
  window.uiContractOmd = { answers: false, held: false, release: null };
}

const refused = { success: false, error: 'connection_unavailable' } as const;

export async function fetchOmdArticlePrice(): Promise<
  ActionResult<{ importId: string; surcharged: string[] }>
> {
  const contract = window.uiContractOmd;
  if (contract.held) {
    await new Promise<void>((release) => {
      contract.release = release;
    });
  }
  return contract.answers ? { success: true, importId: 'omd-article', surcharged: [] } : refused;
}

export async function startOmdPriceRefresh(): Promise<ActionResult<{ importId: string; articles: number }>> {
  return window.uiContractOmd.answers ? { success: true, importId: 'omd-refresh', articles: 4 } : refused;
}

export async function fetchOmdPriceRefreshPart(): Promise<ActionResult<{ outcome: OmdPartOutcome }>> {
  if (!window.uiContractOmd.answers) return refused;
  return {
    success: true,
    outcome: { read: 4, staged: 4, surcharged: [], refused: [], next: null, stopped: null, timeouts: 0 },
  };
}
