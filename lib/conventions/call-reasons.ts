import ts from 'typescript';
import { PRODUCT_ROOTS, type ProductRoot } from './product-source-root';
import { commentsAbove, lineComments, type LineComment } from './source-comments';

// The reasons that stand beside the code they excuse. A rule test finds a case
// in today's code, and the case passes only with a comment directly above it:
//
//   // <rule>: <reason> — <why this case is right>
//
// The reason comes from the rule's closed set. Only a real comment counts, and
// it excuses the one case it stands before, so a second case beside it states
// its own reason. A comment that excuses no case fails, also in a file the rule
// never reads. Whether the reason is true is the reviewer's to judge.

/** The rules whose cases state their reason, each with the product roots its scan reads. */
export const CALL_REASON_ROOTS = {
  'reviewed-set': ['app', 'lib'],
  'separate-writes': ['app', 'lib'],
  'unpaged-read': PRODUCT_ROOTS,
} as const satisfies Readonly<Record<string, readonly ProductRoot[]>>;

type CallReasonRule = keyof typeof CALL_REASON_ROOTS;

/** Shorter than this, an explanation names a category at best, not why this case is right. */
const MINIMUM_EXPLANATION_LENGTH = 30;

type ReasonComment = LineComment & { reason: string; explanation: string };

/** The comments that open a reason of the rule, complete or not. */
export function reasonComments(comments: readonly LineComment[], rule: string): ReasonComment[] {
  const opening = new RegExp(`^//\\s*${rule}:\\s*(.*)$`);
  return comments.flatMap((comment) => {
    const text = opening.exec(comment.text)?.[1];
    if (text === undefined) return [];
    const [reason = '', ...explanation] = text.split(' — ');
    return [{ ...comment, reason: reason.trim(), explanation: explanation.join(' — ').trim() }];
  });
}

export type CallReasons = {
  /** What is wrong with the comment that excuses the case at `node`, or null when it excuses it. */
  problemAt: (node: ts.Node) => string | null;
  /** The 1-based lines whose comment excuses no case. Ask after every case was looked up. */
  unused: () => number[];
};

/** The comments of one rule in one file. */
export function callReasons(
  source: ts.SourceFile,
  rule: CallReasonRule,
  reasons: Readonly<Record<string, string>>,
): CallReasons {
  const all = source.text.includes(`${rule}:`) ? lineComments(source) : [];
  const comments = reasonComments(all, rule);
  const used = new Set<number>();

  /** The nearest comment of the rule directly above the case. */
  const commentAbove = (node: ts.Node): ReasonComment | undefined => {
    const run = new Set(commentsAbove(all, node).map(({ pos }) => pos));
    return comments.findLast(({ pos }) => run.has(pos));
  };

  return {
    problemAt: (node) => {
      const comment = commentAbove(node);
      if (!comment) return `has no "// ${rule}: <reason> — <why>" comment directly above it`;
      if (used.has(comment.pos)) return `shares its ${rule} comment with another case; give each its own`;
      used.add(comment.pos);
      if (!Object.hasOwn(reasons, comment.reason))
        return `has the unknown ${rule} reason "${comment.reason}"; use ${Object.keys(reasons).join(', ')}`;
      return comment.explanation.length < MINIMUM_EXPLANATION_LENGTH
        ? `needs a "— <why>" of ${MINIMUM_EXPLANATION_LENGTH} or more characters`
        : null;
    },
    unused: () => comments.filter(({ pos }) => !used.has(pos)).map(({ line }) => line + 1),
  };
}
