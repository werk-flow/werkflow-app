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

/**
 * The node whose start a comment above `node` stands before: up through
 * `await`, brackets, an assignment and the statement, but never past a sibling
 * that comes first, so the comment of one array element is not the next one's.
 */
function leadNode(node: ts.Node): ts.Node {
  let lead = node;
  for (let parent = lead.parent; parent; parent = lead.parent) {
    const leads =
      ts.isAwaitExpression(parent) ||
      ts.isParenthesizedExpression(parent) ||
      ts.isReturnStatement(parent) ||
      ts.isExpressionStatement(parent) ||
      ts.isVariableStatement(parent) ||
      (ts.isVariableDeclaration(parent) && parent.initializer === lead) ||
      (ts.isVariableDeclarationList(parent) && parent.declarations[0] === lead) ||
      (ts.isBinaryExpression(parent) &&
        parent.right === lead &&
        parent.operatorToken.kind === ts.SyntaxKind.EqualsToken);
    if (!leads) return lead;
    lead = parent;
  }
  return lead;
}

/** The comments in the unbroken run of comment lines directly above `node`, when nothing precedes it on its line. */
export function commentsAbove<Comment extends LineComment>(
  comments: readonly Comment[],
  node: ts.Node,
): Comment[] {
  const source = node.getSourceFile();
  const start = leadNode(node).getStart(source);
  const { line } = source.getLineAndCharacterOfPosition(start);
  if (source.text.slice(source.getPositionOfLineAndCharacter(line, 0), start).trim() !== '') return [];
  const byLine = new Map(comments.filter(({ ownLine }) => ownLine).map((comment) => [comment.line, comment]));
  const above: Comment[] = [];
  for (let next = line - 1; ; next -= 1) {
    const comment = byLine.get(next);
    if (!comment) return above;
    above.unshift(comment);
  }
}
