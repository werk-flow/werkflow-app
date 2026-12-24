import type { LayoutWidth } from './layouts';

type Groups = {
  facts: readonly string[];
  main: readonly string[];
  afterMain?: readonly string[];
  afterFacts?: readonly string[];
  continuation?: readonly string[];
  history?: readonly string[];
};

/** Expected section ids, top to bottom in each independent column. The next
 * region has its own marker and precedes the first ordinary main section. */
export function recordColumns(width: LayoutWidth, groups: Groups): string[][] {
  const { facts, main, afterMain = [], afterFacts = [], continuation = [], history = [] } = groups;
  const tail = [...continuation, ...history];
  if (width === 375) return [[...main, ...afterMain, ...afterFacts, ...facts, ...tail]];
  if (width === 1280 && !facts.length) return [[...main, ...afterMain, ...afterFacts, ...tail]];
  const columns =
    width === 1280
      ? [
          [...facts, ...afterFacts],
          [...main, ...afterMain, ...tail],
        ]
      : [[...facts], [...main, ...tail], [...afterMain, ...afterFacts]];
  return columns.filter((column) => column.length);
}
