const nameCollator = new Intl.Collator('de');

/**
 * The order German readers expect for names: umlauts beside their base letter,
 * case second. The lists' readers sort by name in the database; a list that
 * places a new row by name sorts every row with this order, so the row it
 * shows before the answer and the row the server confirms sit at one index.
 */
export function compareNames(left: string, right: string): number {
  return nameCollator.compare(left, right);
}

/** Rows ordered by their `name`. */
export function compareByName(left: { name: string }, right: { name: string }): number {
  return compareNames(left.name, right.name);
}
