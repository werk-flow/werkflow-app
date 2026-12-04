import { positionNumbers } from './numbering';

// When an offer page says „KI-Entwurf“ (werk-flow/werkflow-planning#541, B20
// of #20): while the offer's content is the version WerkFlow KI's latest
// draft wrote, and after that while a free Position without a price is left.
// The draft puts a free Position in at 0 € for the office to price, and the
// send flow takes a Position at 0 €, so a save of the unchanged draft does not
// confirm it.

/** What the label reads of a Position: stored, costed or about to be saved alike. */
type LabelPosition =
  | { kind: 'text' | 'adjustment'; name: string }
  | { kind: 'free'; name: string; source: unknown; unitPriceCents: number };

/** What the label names: the free Positionen at 0 €, as „1.3 Montage“. */
export type OfferAiDraftNote = { unpriced: string[] };

/** The label of an offer whose latest WerkFlow KI draft wrote `draftVersion`; null when none shows. */
export function offerAiDraftNote(
  content: { contentVersion: number; sections: readonly { positions: readonly LabelPosition[] }[] },
  draftVersion: number | null,
): OfferAiDraftNote | null {
  // A draft newer than the content shown committed after the content was read: the content is older office
  // content, and the draft's own refresh shows it with its label.
  if (draftVersion === null || draftVersion > content.contentVersion) return null;
  const unpriced = content.sections.flatMap((section, sectionIndex) => {
    // Numbered as the editor and the PDF print them: a text line counts no number.
    const numbers = positionNumbers(String(sectionIndex + 1), section.positions);
    return section.positions.flatMap((position, positionIndex) =>
      position.kind === 'free' && !position.source && position.unitPriceCents === 0
        ? [`${numbers[positionIndex] ?? ''} ${position.name}`]
        : [],
    );
  });
  return content.contentVersion === draftVersion || unpriced.length > 0 ? { unpriced } : null;
}
