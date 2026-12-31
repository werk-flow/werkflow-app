import { execFileSync } from 'node:child_process';
import { publicationBase } from '../testing/publication/shrink-only-lists';
import { reasonProblem } from './call-reasons';
import {
  type DatabaseFunction,
  outsideQuotes,
  type SqlReason,
  type SqlReasonRule,
} from './database-functions';
import { repositoryRoot } from './product-sources';
import { MINIMUM_REASON_LENGTH } from './register-reasons';

// The reasons that excuse a database function from a rule. A migration states
// them beside the statement, because it never changes once it is applied:
//
//   -- <rule>: <reason> — <why this case is right>
//
// The comment has its line to itself, directly above the statement it excuses,
// or above the `create function` for `retry-key`. It excuses one case. A
// function that is defined again, or whose volatility changes, states its
// reasons again. Whether a reason is true is the reviewer's to judge.
//
// A case without a comment passes in two ways only:
// - a reviewed entry, `key: '<migration version>: <why>'`, for a case that was
//   judged before the comments existed, or that a wider scan found later. It
//   holds for that migration's definition alone, and `main` must already have
//   the migration: one that a change adds can still carry the comment.
// - debt: the number of cases a function had when its rule came. It only falls.

export const SQL_REASONS: Readonly<Record<SqlReasonRule, Readonly<Record<string, string>>>> = {
  'member-read': {
    'access-predicate': 'the function is itself the predicate that answers who has access',
    'refuses-only': 'the row can only refuse; a suspended member gains nothing from it',
    'not-a-permission': 'the row decides no access: it names or counts people whatever their access',
  },
  'retry-key': {
    'read-only': 'the function writes nothing',
    'own-comparison': 'it compares the whole request with the first one itself and refuses a changed one',
  },
  'state-read': {
    serialized: 'another lock already orders every writer of this state',
    'final-state': 'the state it finds never changes again',
    'order-free': 'the result is right whichever writer commits first',
    'constraint-decides': 'a constraint or a later locked check refuses the outcome of a lost race',
  },
  'version-bump': {
    serialized: 'another lock already orders every writer of this row',
    'order-free': 'the update decides nothing and is right in any order',
    'target-value': 'the update sets a target value, so a repeat changes nothing',
  },
};

/** One place in a function that breaks a rule unless a reason excuses it. */
export type SqlCase = {
  fn: DatabaseFunction;
  /** What a reviewed entry names: the signature, with `::<table>` where the rule judges a table. */
  key: string;
  /** Its offset in `fn.body`; null when the whole function is the case. */
  at: number | null;
  problem: string;
};

/** The distinct cases, by the key a reviewed entry names. */
export const keysOf = (cases: readonly SqlCase[]): string[] => [...new Set(cases.map(({ key }) => key))];

type Accepted = {
  reviewed?: Readonly<Record<string, string>>;
  /** The versions of the migrations a reviewed entry may name. */
  published?: ReadonlySet<string>;
  debt?: Readonly<Record<string, number>>;
};

const versionOf = (file: string): string => /(\d{14})_[^/]*$/.exec(file)?.[1] ?? file;

/** The versions of the migrations that `main` holds at the merge base. */
export function publishedMigrations(): Set<string> {
  const base = publicationBase(repositoryRoot);
  const files = execFileSync('git', ['ls-tree', '--name-only', base, 'supabase/migrations/'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
  });
  return new Set(files.split('\n').filter(Boolean).map(versionOf));
}

/** Whether the comment stands above the statement that holds the case, with no other statement between. */
function standsBefore(comment: SqlReason, { fn, at }: SqlCase): boolean {
  if (comment.at === null || at === null) return comment.at === at;
  return (
    comment.at <= at && !/;|\b(?:then|else|loop|begin)\b/.test(outsideQuotes(fn.body).slice(comment.at, at))
  );
}

/** What is wrong with a reviewed entry, judged by itself; null when it excuses a case. */
function reviewedProblem(
  key: string,
  text: string,
  cases: readonly SqlCase[],
  published: ReadonlySet<string>,
): string | null {
  const [, version, reason = ''] = /^(\d{14}): ([^]*)$/.exec(text) ?? [];
  if (!version) return 'names no migration; write "<migration version>: <why>"';
  if (!published.has(version)) return 'names a migration that main does not have; state the reason there';
  if (reason.trim().length < MINIMUM_REASON_LENGTH)
    return `needs a reason of ${MINIMUM_REASON_LENGTH} or more characters`;
  return cases.some((found) => found.key === key && versionOf(found.fn.file) === version)
    ? null
    : `excuses nothing that ${version} defines; delete it, and state a reason that still holds as a comment in the newer migration`;
}

/** The functions whose number of unexcused cases differs from their debt. */
function debtProblems(
  rule: SqlReasonRule,
  open: readonly SqlCase[],
  debt: Readonly<Record<string, number>>,
): string[] {
  const signatures = new Set([...open.map(({ fn }) => fn.signature), ...Object.keys(debt)]);
  return [...signatures].flatMap((signature) => {
    const cases = open.filter(({ fn }) => fn.signature === signature);
    const known = Object.hasOwn(debt, signature) ? (debt[signature] ?? 0) : 0;
    if (cases.length > known) {
      const places = [...new Set(cases.map(({ fn, key, problem }) => `${key} in ${fn.file} ${problem}`))];
      const owed = known > 0 ? ` (${cases.length} cases, ${known} known)` : '';
      return [
        `${places.join('; ')}${owed}: fix it, or state "-- ${rule}: <reason> — <why>" directly above it`,
      ];
    }
    if (cases.length === known && known > 0) return [];
    return [`${signature} has ${cases.length} open ${rule} cases, not ${known}: lower or delete its entry`];
  });
}

/** Every case no reason excuses, and every reason, reviewed entry and debt that excuses nothing real. */
export function sqlReasonFindings(
  rule: SqlReasonRule,
  functions: readonly DatabaseFunction[],
  cases: readonly SqlCase[],
  { reviewed = {}, published = new Set(), debt = {} }: Accepted = {},
): string[] {
  if (functions.length === 0) return [`the ${rule} scan read no function`];
  const used = new Set<SqlReason>();
  const findings: string[] = [];
  const open = cases.filter((found) => {
    const comment = found.fn.reasons.findLast(
      (reason) => reason.rule === rule && !used.has(reason) && standsBefore(reason, found),
    );
    if (comment) {
      used.add(comment);
      const problem = reasonProblem(comment, rule, SQL_REASONS[rule]);
      if (problem) findings.push(`${found.fn.file}:${comment.line} ${problem}`);
      return false;
    }
    const entry = Object.hasOwn(reviewed, found.key) ? reviewed[found.key] : undefined;
    return entry === undefined || !entry.startsWith(`${versionOf(found.fn.file)}: `);
  });
  for (const [key, text] of Object.entries(reviewed)) {
    const problem = reviewedProblem(key, text, cases, published);
    if (problem) findings.push(`The reviewed ${rule} entry ${key} ${problem}`);
  }
  for (const fn of functions)
    for (const reason of fn.reasons)
      if (reason.rule === rule && !used.has(reason))
        findings.push(
          `${fn.file}:${reason.line} excuses no ${rule} case; delete it or move it directly above one`,
        );
  return [...findings, ...debtProblems(rule, open, debt)];
}
