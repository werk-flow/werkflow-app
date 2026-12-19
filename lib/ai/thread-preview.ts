// The line of a thread's last message the chat list shows under its title
// (werk-flow/werkflow-planning#862): plain text on one line, read when the
// list is read, so the list carries a few words and never a whole answer.

/** Characters of the last message the list carries; the row cuts it to its width. */
const THREAD_PREVIEW_CHARACTERS = 160;
/** Characters of a message the line is made from: enough for its words, and a bound on the syntax search. */
const SOURCE_CHARACTERS = THREAD_PREVIEW_CHARACTERS * 8;

/** Markdown syntax that wraps words, without the words it wraps. */
const WRAPPERS = /(\*\*|__|~~|`+)/gu;

/**
 * Text cut off before its syntax closed, without that syntax: a link or image keeps the label it reached,
 * and an emphasis mark whose closing mark lay past the cut goes.
 */
function openedBeforeTheCut(text: string): string {
  return text.replace(/!?\[([^\]]*)(?:\]\([^)]*)?$/u, '$1').replace(/(^|[\s(])[*_](?=\S)/gu, '$1');
}

/**
 * A message's text as one line of plain words: links and images keep their
 * label, headings, list and quote marks and emphasis lose their syntax, and
 * every run of white space becomes one space. Null when no word is left.
 * Only the message's beginning is read; a line cut there ends in an ellipsis.
 */
export function threadPreview(text: string): string | null {
  const source = Array.from(text);
  const cut = source.length > SOURCE_CHARACTERS;
  const plain = (cut ? source.slice(0, SOURCE_CHARACTERS).join('') : text)
    .replace(/^```.*$/gmu, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+[.)])\s+/gmu, '')
    .replace(WRAPPERS, '')
    // Single `*` or `_` emphasis opens after a space and closes before one or a mark; inside a word it stays.
    .replace(/(^|[\s(])([*_])(\S(?:[\s\S]*?\S)?)\2(?=[\s.,;:!?)]|$)/gu, '$1$3');
  const line = (cut ? openedBeforeTheCut(plain) : plain).replace(/\s+/gu, ' ').trim();
  if (line === '') return null;
  const characters = Array.from(line);
  if (!cut && characters.length <= THREAD_PREVIEW_CHARACTERS) return line;
  return `${characters
    .slice(0, THREAD_PREVIEW_CHARACTERS - 1)
    .join('')
    .trimEnd()}…`;
}
