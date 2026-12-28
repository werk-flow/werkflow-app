import ts from 'typescript';
import { parseProductSource } from './product-sources';

// The words a source says, for the tests that compare the phone's German with the web's.

/** The words of a source: its literals, the parts of its templates and its JSX text. */
export function sourceWords(file: string, text?: string): Set<string> {
  const words = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateLiteralToken(node)) {
      const jsx = ts.isJsxText(node) || ts.isJsxAttribute(node.parent);
      const displayed = jsx ? node.text.replaceAll('&amp;', '&') : node.text;
      words.add(displayed.replace(/\s+/g, ' ').trim());
    }
    ts.forEachChild(node, visit);
  };
  visit(parseProductSource(file, text));
  return words;
}

/** Only its German text, not a key such as `pending` or `de-DE`. */
export const germanSourceWords = (file: string): string[] =>
  [...sourceWords(file)].filter(
    (words) => /[a-zäöüß]{2}/.test(words) && (/^[A-ZÄÖÜ]/.test(words) || words.includes(' ')),
  );
