import {
  type DatabaseFunction,
  insideParentheses,
  openBlocks,
  outsideQuotes,
  statementAt,
  statementsOf,
} from './database-functions';
import type { SqlCase } from './sql-reasons';

// The scans behind database-function-races.test.ts, which states the rules.
// The state reads are in database-state-reads.ts.

const KEY_PARAMETER =
  /^p_(?:expected_[a-z_0-9]+|[a-z_0-9]*(?:version|revision)[a-z_0-9]*|operation_id|[a-z_0-9]*attempt_key)$/;
const JSON_VERSION = /->>\s*'(?:expected_?)?version'/;
// A row lock and its optional `of` list; a lock without one holds every table the statement reads.
const ROW_LOCK = /\bfor\s+(?:no\s+key\s+)?update\b(?:\s+of\s+([a-z_0-9]+(?:\s*,\s*[a-z_0-9]+)*))?/;
export const SHARE_OR_STRONGER =
  /\bfor\s+(?:share|no\s+key\s+update|update)\b(?:\s+of\s+([a-z_0-9]+(?:\s*,\s*[a-z_0-9]+)*))?/;
export const NOT_AN_ALIAS =
  /^(?:where|join|inner|left|right|full|cross|on|using|for|order|group|limit|set|into|returning|natural|union|except|intersect)$/;
export const UPDATE =
  /\bupdate\s+(?:only\s+)?(?:public\.)?([a-z_][a-z_0-9]*)(?:\s+(?:as\s+)?(?!set\b)[a-z_][a-z_0-9]*)?\s+set\b/g;
const VERSION_BUMP = /\b(?:[a-z_]+_)?(?:version|revision)\s*=\s*[^,;]*?\+\s*1\b/;
const EXPECTED_VERSION_FILTER = /\bwhere\b[^;]*\b(?:[a-z_]+_)?(?:version|revision)\s*=\s*p_[a-z_0-9]+/;

/** Whether the statement gives the name to a query of its own (`with jobs as (…)`), so the bare name is no table. */
export function isQueryName(statement: string, name: string): boolean {
  return new RegExp(String.raw`\b${name}\s+as\s+(?:(?:not\s+)?materialized\s+)?\(`).test(statement);
}

/** Whether the statement locks rows of `public.<table>`, named with its schema, with the given clause. */
function locksTable(statement: string, table: string, clause: RegExp = ROW_LOCK): boolean {
  const lock = clause.exec(statement);
  const reads = [
    ...statement.matchAll(
      new RegExp(String.raw`\bpublic\.${table}\b(?:\s+(?:as\s+)?([a-z_][a-z_0-9]*))?`, 'g'),
    ),
  ];
  if (!lock || reads.length === 0 || isQueryName(statement, table)) return false;
  const targets = lock[1]?.split(',').map((name) => name.trim());
  if (!targets) return true;
  const names = reads.map((read) => (read[1] && !NOT_AN_ALIAS.test(read[1]) ? read[1] : table));
  return names.some((name) => targets.includes(name));
}

/** Whether an earlier statement of the body locks rows of `public.<table>`; SQL text inside quotes locks nothing. */
function lockedBefore(body: string, index: number, table: string): boolean {
  return statementsOf(outsideQuotes(body).slice(0, index)).some(({ text }) => locksTable(text, table));
}

/** Every version bump without a lock or without a key, by `signature::table`. */
export function unguardedVersionBumps(functions: readonly DatabaseFunction[]): SqlCase[] {
  const cases: SqlCase[] = [];
  for (const fn of functions) {
    const keyed =
      fn.isTrigger || fn.parameters.some((name) => KEY_PARAMETER.test(name)) || JSON_VERSION.test(fn.body);
    for (const match of fn.body.matchAll(UPDATE)) {
      const table = match[1] ?? '';
      const statement = fn.body.slice(match.index, statementAt(outsideQuotes(fn.body), match.index).end);
      const assignments = statement.split(/\bwhere\b/)[0] ?? '';
      if (!VERSION_BUMP.test(assignments)) continue;
      const locked = EXPECTED_VERSION_FILTER.test(statement) || lockedBefore(fn.body, match.index, table);
      if (locked && keyed) continue;
      const missing = [
        locked ? null : `locks no ${table} row first`,
        keyed ? null : 'takes no expected version or retry key',
      ];
      cases.push({
        fn,
        key: `${fn.signature}::${table}`,
        at: match.index,
        problem: missing.filter(Boolean).join(' and '),
      });
    }
  }
  return cases;
}

/** Clock events written without the person's employee record locked first. */
export function unlockedClockEvents(functions: readonly DatabaseFunction[]): string[] {
  return functions.flatMap((fn) =>
    [...fn.body.matchAll(/\binsert\s+into\s+public\.time_entries\b/g)]
      .filter((match) => !lockedBefore(fn.body, match.index, 'employee_records'))
      .map(() => `${fn.file}: ${fn.name} writes a clock event without locking the employee record`),
  );
}

/** A job's project read into a variable without a lock that a project move waits for. */
export function unlockedJobProjectCopies(functions: readonly DatabaseFunction[]): string[] {
  const copy = /\bselect\b[^;]*\bproject_id\b[^;]*\binto\b[^;]*\bfrom\s+public\.jobs\b[^;]*/g;
  return functions.flatMap((fn) =>
    [...outsideQuotes(fn.body).matchAll(copy)]
      .filter((match) => !locksTable(match[0], 'jobs', SHARE_OR_STRONGER))
      .map(() => `${fn.file}: ${fn.name} copies a job's project without locking the job`),
  );
}

const RETRY_KEY = /^p_(?:[a-z_0-9]*attempt_key|idempotency_key|operation_id)$/;
// A SECURITY DEFINER function claims through the step no role executes (supabase/tests/security_boundaries.sql).
const CLAIM =
  /\bapp_private\.claim_write_attempt(?:_step)?\s*\(\s*([a-z_0-9]+)\s*,\s*([a-z_0-9]+)\s*,\s*([a-z_0-9]+)\s*,\s*'([^']*)'/g;

// A guard named to raise when the actor may not act. A predicate answers whether; `perform` would
// discard its answer, so it guards only as `if not <predicate>(…) then raise`.
const GUARD = String.raw`(?:lock_[a-z_0-9]*actor[a-z_0-9]*|lock_request_manager|lock_inventory_manager|assert_[a-z_0-9]+|require_[a-z_0-9]+)`;
const PREDICATE = String.raw`(?:[a-z_0-9]*_)?(?:is|has|can)_[a-z_0-9]+`;
const CALLEE = String.raw`(?:app_private|public)\.`;

// What may precede the claim in its statement: it runs whenever the statement does.
const STANDALONE_CLAIM = /^\s*(?:begin\s+)?(?:perform\s+|[a-z_][a-z_0-9]*\s*:=\s*)$/;

function claimAlwaysRuns(code: string, index: number): boolean {
  const start = code.lastIndexOf(';', index) + 1;
  const before = code.slice(0, start);
  if (openBlocks(before) !== 0 || /\bexception\s+when\b/.test(before)) return false;
  const prefix = code.slice(start, index);
  if (STANDALONE_CLAIM.test(prefix)) return true;
  // IF NOT claim(...) THEN always evaluates the call. A compound condition need not.
  if (!/^\s*if\s+not\s+$/.test(prefix)) return false;
  const args = code.indexOf('(', index) + 1;
  return /^\)\s*then\b/.test(code.slice(args + insideParentheses(code, args).length));
}

/** Whether a statement before `index`, on every path, guards `actor`: a raising guard, or a predicate whose false raises. */
function actorCheckedBefore(code: string, index: number, actor: string): boolean {
  const call = String.raw`\s*\([^;]*\b${actor}\b`;
  const raising = new RegExp(String.raw`^\s*(?:begin\s+)?perform\s+${CALLEE}${GUARD}${call}`);
  // The negated predicate is the whole condition: another term could let the actor through.
  const refusedPredicate = new RegExp(
    String.raw`^\s*(?:begin\s+)?if\s+not\s+${CALLEE}${PREDICATE}\s*\([^;()]*\b${actor}\b[^;()]*\)\s*then\s+raise\b`,
  );
  let start = 0;
  for (const statement of code.slice(0, index).split(';')) {
    const guards = raising.test(statement) || refusedPredicate.test(statement);
    if (guards && openBlocks(code.slice(0, start)) === 0) return true;
    start += statement.length + 1;
  }
  return false;
}

/** What is missing from the claim of the function's retry key; null when it is claimed as the rule asks. */
function claimProblem(fn: DatabaseFunction, key: string): string | null {
  const operation = fn.name.slice('public.'.length);
  const code = outsideQuotes(fn.body);
  // A call spelled inside a string or an EXECUTE claims nothing.
  const claim = [...fn.body.matchAll(CLAIM)].find((match) => code.startsWith('app_private', match.index));
  if (!claim) return `takes ${key} and claims no attempt`;
  const [, , actor = '', claimedKey, claimedOperation] = claim;
  if (claimedKey !== key || claimedOperation !== operation)
    return `claims ${claimedKey} as '${claimedOperation}', not ${key} as '${operation}'`;
  if (!actorCheckedBefore(code, claim.index, actor)) return `claims its attempt before it checks ${actor}`;
  if (/\breturn\b/.test(code.slice(0, claim.index))) return 'returns before it claims its attempt';
  return claimAlwaysRuns(code, claim.index) ? null : 'claims its attempt on one branch only';
}

/** Public functions whose retry key no claim guards, by signature. The whole function is the case. */
export function unclaimedAttempts(functions: readonly DatabaseFunction[]): SqlCase[] {
  return functions.flatMap((fn) => {
    const key = fn.parameters.find((name) => RETRY_KEY.test(name));
    if (!fn.name.startsWith('public.') || !key) return [];
    const problem = claimProblem(fn, key);
    return problem ? [{ fn, key: fn.signature, at: null, problem }] : [];
  });
}
