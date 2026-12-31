import type { ActionResult } from '@/lib/action-result';
import type { OmdBasketLookup, OmdPartOutcome, OmdRefreshPartInput } from '@/lib/inventory/omd-schemas';

// The OMD price fetch and the basket lookup ask a wholesaler from the server
// only; no contract reaches one. Every fetch is refused here, unless a test lets the stand
// answer: then each article is staged in a draft batch, whose preview and
// confirm are the wholesaler import's stand-ins (./wholesaler-import-boundaries.tsx).

type OmdContract = {
  /** Whether the fetches answer instead of refusing. */
  answers: boolean;
  /** Keeps a fetch, or each part of the bulk refresh, waiting until `release` is called. */
  held: boolean;
  release: (() => void) | null;
  /** Each part's input, in the order the dialog asked. */
  parts: OmdRefreshPartInput[];
  /** Each basket lookup the page posted, in order. */
  lookups: { basketId: string; after: string | null }[];
};

declare global {
  interface Window {
    uiContractOmd: OmdContract;
  }
}

function initializeOmdBoundary(): void {
  window.uiContractOmd = { answers: false, held: false, release: null, parts: [], lookups: [] };
}

const refused = { success: false, error: 'connection_unavailable' } as const;

/** Waits while a test holds the fetch, until it calls `release`. */
async function whileHeld(contract: OmdContract): Promise<void> {
  if (!contract.held) return;
  await new Promise<void>((release) => {
    contract.release = release;
  });
}

export async function fetchOmdArticlePrice(): Promise<
  ActionResult<{ importId: string; surcharged: string[] }>
> {
  const contract = window.uiContractOmd;
  await whileHeld(contract);
  return contract.answers ? { success: true, importId: 'omd-article', surcharged: [] } : refused;
}

/**
 * The basket lookup's route (components/inventar/ids-basket-omd-request.ts):
 * the basket's unknown line is found, another article the wholesaler does not
 * know, and two article numbers are left for the next part.
 */
export async function requestBasketLookup(
  basketId: string,
  after: string | null,
): Promise<ActionResult<{ lookup: OmdBasketLookup }> | null> {
  const contract = window.uiContractOmd;
  contract.lookups.push({ basketId, after });
  await whileHeld(contract);
  if (!contract.answers) return refused;
  return {
    success: true,
    lookup: {
      importId: 'omd-basket',
      found: [
        {
          articleNumber: 'NR-1801',
          name: 'Kupferrohr 18 mm für Testanlagen',
          unit: 'meter',
          priceKind: 'net',
          priceQuantity: 100,
          priceCents: 12345,
        },
      ],
      surcharged: [],
      refused: [{ articleNumber: 'NR-1899', reason: 'Den Artikel gibt es beim Großhandel nicht.' }],
      stopped: null,
      next: { after: 'NR-1899', remaining: 2 },
    },
  };
}

export async function startOmdPriceRefresh(): Promise<ActionResult<{ importId: string; articles: number }>> {
  return window.uiContractOmd.answers ? { success: true, importId: 'omd-refresh', articles: 8 } : refused;
}

/** Two parts of 4 articles; the first ends on two timeouts in a row, the second refuses one article. */
export async function fetchOmdPriceRefreshPart(
  input: OmdRefreshPartInput,
): Promise<ActionResult<{ outcome: OmdPartOutcome }>> {
  const contract = window.uiContractOmd;
  if (!contract.answers) return refused;
  contract.parts.push(input);
  await whileHeld(contract);
  const first = input.after === null;
  return {
    success: true,
    outcome: {
      read: 4,
      staged: first ? 2 : 3,
      surcharged: [],
      refused: first
        ? []
        : [{ articleNumber: 'NR-1508', reason: 'Den Artikel gibt es beim Großhandel nicht.' }],
      next: first ? 'NR-1504' : null,
      stopped: null,
      timeouts: first ? 2 : 0,
    },
  };
}

initializeOmdBoundary();
