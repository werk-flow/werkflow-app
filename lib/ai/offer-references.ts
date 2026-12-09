import { positionNumbers } from '@/lib/offers/numbering';

/**
 * How WerkFlow KI names each line of a Titel: a priced line by the number the
 * editor prints („1.2“), a text line, which prints none, as the n-th text line
 * („1.t1“). angebot_lesen returns these and positionen_entwerfen keeps a line
 * by them, so a draft can keep a text line too.
 */
export function offerLineReferences(
  sectionNumber: string,
  positions: ReadonlyArray<{ kind: string }>,
): string[] {
  const numbers = positionNumbers(sectionNumber, positions);
  let texts = 0;
  return numbers.map((number) => {
    if (number !== null) return number;
    texts += 1;
    return `${sectionNumber}.t${texts}`;
  });
}
