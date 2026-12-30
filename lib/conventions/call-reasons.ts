import ts from 'typescript';
import { PRODUCT_ROOTS, type ProductRoot } from './product-source-root';

// The reasons that stand beside the code they excuse. A rule test finds a case
// in today's code, and the case passes only with a comment directly above it:
//
//   // <rule>: <reason> — <why this case is right>
//
// The reason comes from the rule's closed set. One comment excuses one case,
// so a second case beside it states its own reason, and a comment that excuses
// no case fails, also in a file the rule never reads. Whether the reason is true is the reviewer's to judge.

/** The rules whose cases state their reason, each with the product roots its scan reads. */
export const CALL_REASON_ROOTS = {
  'separate-writes': ['app', 'lib'],
  'unpaged-read': PRODUCT_ROOTS,
} as const satisfies Readonly<Record<string, readonly ProductRoot[]>>;

type CallReasonRule = keyof typeof CALL_REASON_ROOTS;

/** Shorter than this, an explanation names a category at best, not why this case is right. */
const MINIMUM_EXPLANATION_LENGTH = 30;

type ReasonComment = { reason: string; explanation: string; used: boolean };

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
  const lines = source.text.split(/\r?\n/);
  const opening = new RegExp(`^//\\s*${rule}:\\s*(.*)$`);
  const comments = new Map<number, ReasonComment>();
  lines.forEach((content, index) => {
    const text = opening.exec(content.trim())?.[1];
    if (text === undefined) return;
    const [reason = '', ...explanation] = text.split(' — ');
    comments.set(index, { reason: reason.trim(), explanation: explanation.join(' — ').trim(), used: false });
  });

  /** The nearest comment of the rule in the unbroken run of comment lines above the case. */
  const commentAbove = (node: ts.Node): ReasonComment | undefined => {
    const start = source.getLineAndCharacterOfPosition(node.getStart(source)).line;
    for (let line = start - 1; lines[line]?.trim().startsWith('//'); line -= 1) {
      const comment = comments.get(line);
      if (comment) return comment;
    }
    return undefined;
  };

  return {
    problemAt: (node) => {
      const comment = commentAbove(node);
      if (!comment) return `has no "// ${rule}: <reason> — <why>" comment directly above it`;
      if (comment.used) return `shares its ${rule} comment with another case; give each its own`;
      comment.used = true;
      if (!Object.hasOwn(reasons, comment.reason))
        return `has the unknown ${rule} reason "${comment.reason}"; use ${Object.keys(reasons).join(', ')}`;
      return comment.explanation.length < MINIMUM_EXPLANATION_LENGTH
        ? `needs a "— <why>" of ${MINIMUM_EXPLANATION_LENGTH} or more characters`
        : null;
    },
    unused: () => [...comments].filter(([, { used }]) => !used).map(([line]) => line + 1),
  };
}
