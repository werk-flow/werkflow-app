import { getInventoryUnitLabel } from '@/lib/inventory/types';
import { normalizeInventoryUnitInput } from '@/lib/inventory/units';
import type {
  IdsBasketArticle,
  IdsBasketChoice,
  IdsBasketProposal,
  StoredBasketLine,
} from './basket-schemas';

// The server's proposal per basket line and the unit rule the takeover screen
// and take_over_ids_basket share (werk-flow/werkflow-planning#736, design
// section 4). Pure, so the screen marks a line before the submit exactly where
// the database would refuse it.

/** What the server found for one line's article number and GTIN. */
export type IdsLineMatches = {
  /** The active article whose reference of this supplier carries the article number. */
  reference: IdsBasketArticle | null;
  /** The active articles that carry the line's GTIN as a barcode. */
  gtinArticles: readonly IdsBasketArticle[];
  /** This supplier's catalog row with the article number. */
  catalogArticle: { id: string; name: string; unit: string } | null;
};

/**
 * In the design's order: the supplier reference, the one GTIN match, the
 * supplier's catalog row, else „Artikel wählen“. Two or more GTIN matches
 * propose nothing.
 */
export function proposeBasketLine(matches: IdsLineMatches): IdsBasketProposal {
  if (matches.reference) return { choice: 'reference', article: matches.reference };
  const [only, ...others] = matches.gtinArticles;
  if (only && others.length === 0) return { choice: 'gtin', article: only };
  if (matches.catalogArticle) return { choice: 'catalog', catalogArticle: matches.catalogArticle };
  return { choice: 'item' };
}

/**
 * The article numbers „Beim Großhandel nachschlagen“ asks the wholesaler for:
 * each line proposing „Artikel wählen“ whose number is not blank, once, in
 * line order. A line with an article or a catalog row is never asked for.
 */
export function lookupArticleNumbers(
  lines: readonly { line: Pick<StoredBasketLine, 'articleNumber'>; proposal: IdsBasketProposal }[],
): string[] {
  const numbers = lines.flatMap(({ line, proposal }) =>
    proposal.choice === 'item' && line.articleNumber.trim() !== '' ? [line.articleNumber] : [],
  );
  return [...new Set(numbers)];
}

/**
 * „Nicht übernehmen“ for a line the shop could not resolve and for an
 * alternative or as-needed line; otherwise the proposal.
 */
export function initialBasketChoice(line: StoredBasketLine, proposal: IdsBasketProposal): IdsBasketChoice {
  const kind = line.kind?.toLowerCase() ?? null;
  if (line.errorCode !== null || kind === 'alternate' || kind === 'provis') return 'skip';
  return proposal.choice;
}

type OfferedLine = { proposal: IdsBasketProposal; withoutArticleAllowed: boolean };

/** Whether the line offers this choice: its proposal, another article, without one where allowed, or none. */
export function offersBasketChoice(line: OfferedLine, choice: IdsBasketChoice): boolean {
  if (choice === 'reference' || choice === 'gtin' || choice === 'catalog')
    return line.proposal.choice === choice;
  if (choice === 'without_article') return line.withoutArticleAllowed;
  return true;
}

/**
 * The office's choice while the line still offers it. A refresh that changed
 * the proposal (another session adopted or retired an article) takes the
 * line back to its initial choice, never sending a choice the line lost.
 */
export function keptBasketChoice(
  line: OfferedLine & { initialChoice: IdsBasketChoice },
  choice: IdsBasketChoice,
): IdsBasketChoice {
  return offersBasketChoice(line, choice) ? choice : line.initialChoice;
}

/**
 * Whether an article counts the line: in the line's unit, or in its
 * reference's purchase unit. A line whose code maps to no unit fits none.
 */
export function articleFitsUnit(
  lineUnit: string | null,
  article: { unit: string; purchaseUnit: string | null },
): boolean {
  return lineUnit !== null && (lineUnit === article.unit || lineUnit === article.purchaseUnit);
}

/** „Einheit passt nicht: Shop liefert Dutzend, Artikel zählt in Stück“. */
export function unitMismatchMessage(lineUnitLabel: string, articleUnit: string): string {
  const shopUnit = normalizeInventoryUnitInput(lineUnitLabel);
  if (shopUnit !== null && shopUnit === normalizeInventoryUnitInput(articleUnit))
    return `Einheit passt nicht: WerkFlow kann „${lineUnitLabel}“ aus dem Shop keiner Einheit des Artikels zuordnen`;
  return `Einheit passt nicht: Shop liefert ${lineUnitLabel}, Artikel zählt in ${getInventoryUnitLabel(articleUnit)}`;
}
