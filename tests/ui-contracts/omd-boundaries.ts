import type { ActionResult } from '@/lib/action-result';
import type { OmdPartOutcome, OmdRefreshPartInput } from '@/lib/inventory/omd-schemas';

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
  /** Each part's input, in the order the dialog asked. */
  parts: OmdRefreshPartInput[];
};

declare global {
  interface Window {
    uiContractOmd: OmdContract;
  }
}

export function initializeOmdBoundary(): void {
  window.uiContractOmd = { answers: false, held: false, release: null, parts: [] };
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
  return window.uiContractOmd.answers ? { success: true, importId: 'omd-refresh', articles: 8 } : refused;
}

/** Two parts of 4 articles; the first ends on two timeouts in a row. */
export async function fetchOmdPriceRefreshPart(
  input: OmdRefreshPartInput,
): Promise<ActionResult<{ outcome: OmdPartOutcome }>> {
  const contract = window.uiContractOmd;
  if (!contract.answers) return refused;
  contract.parts.push(input);
  const first = input.after === null;
  return {
    success: true,
    outcome: {
      read: 4,
      staged: first ? 2 : 4,
      surcharged: [],
      refused: [],
      next: first ? 'NR-1504' : null,
      stopped: null,
      timeouts: first ? 2 : 0,
    },
  };
}
