import ts from 'typescript';

/** A `//` comment of a file: its text with the slashes, where it starts, and whether it has the line to itself. */
export type LineComment = { text: string; pos: number; line: number; ownLine: boolean };

/**
 * The `//` comments of a parsed file, in order. They come from the space
 * between the tokens, so comment-shaped text in a string, a template or JSX
 * text is none.
 */
export function lineComments(source: ts.SourceFile): LineComment[] {
  const { text } = source;
  const found = new Map<number, LineComment>();
  const collect = (pos: number): void => {
    const ranges = [
      ...(ts.getTrailingCommentRanges(text, pos) ?? []),
      ...(ts.getLeadingCommentRanges(text, pos) ?? []),
    ];
    for (const range of ranges) {
      if (range.kind !== ts.SyntaxKind.SingleLineCommentTrivia) continue;
      const { line } = source.getLineAndCharacterOfPosition(range.pos);
      const lineStart = source.getPositionOfLineAndCharacter(line, 0);
      found.set(range.pos, {
        text: text.slice(range.pos, range.end),
        pos: range.pos,
        line,
        ownLine: text.slice(lineStart, range.pos).trim() === '',
      });
    }
  };
  (function visit(node: ts.Node): void {
    if (ts.isJSDoc(node) || ts.isJsxText(node)) return;
    const children = node.getChildren(source);
    if (children.length === 0) collect(node.pos);
    else children.forEach(visit);
  })(source);
  return [...found.values()].sort((first, second) => first.pos - second.pos);
}
