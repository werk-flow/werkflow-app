import { type DatabaseFunction, insideParentheses, outsideQuotes, splitTopLevel } from './database-functions';
import type { SqlCase } from './sql-reasons';

// The scan behind effective-member-checks.test.ts, which states the rule.

// Qualified, or bare under an older function's `search_path = public`, with its alias.
const MEMBERSHIP_READ =
  /(?:\bpublic\s*\.\s*|(?<![.\w]))organization_members\b(?:\s+(?:as\s+)?([a-z_][a-z_0-9]*))?/g;
const NOT_AN_ALIAS =
  /^(?:where|join|inner|left|right|cross|full|on|using|for|order|group|limit|set|returning|natural|union|except|intersect|window|having)$/;
const LOCKING_PREDICATE = /\bapp_private\s*\.\s*(?:effective_member_role|lock_member_actor)\s*\(/g;
const READ_ONLY_PREDICATE =
  /\bapp_private\s*\.\s*p1_24_(?:has_effective_access|effective_access_state)\s*\(/g;

/** The text with whitespace removed around `.`, `=`, commas and parentheses. */
const tight = (text: string): string => text.replace(/\s*([.=,()])\s*/g, '$1').trim();

type Level = { start: number; end: number; parent: number; text: string; negated: boolean };

/** Whether the text ends in a `not` (or `not exists`) that negates what follows it. */
const endsInNot = (text: string): boolean => /\bnot(?:\s+exists)?\s*$/.test(text);

/** A truth test after a condition that keeps the rows where it does not hold. */
const NEGATIVE_USE =
  /^\s*(?:is\s+(?:not\s+true|false|null|unknown|distinct\b)|is\s+not\s+distinct\s+from\s+false\b|=\s*false\b|<>|!=|not\s+in\b)/;

/**
 * The parenthesis levels of the statement: where each spans, which encloses
 * it, its text with nested groups blanked, and whether a `not` negates it.
 */
function parenLevels(statement: string): Level[] {
  const levels: Level[] = [{ start: 0, end: statement.length, parent: -1, text: '', negated: false }];
  const own: string[][] = [[]];
  const open = [0];
  let from = 0;
  for (let index = 0; index < statement.length; index += 1) {
    const char = statement[index];
    if (char !== '(' && char !== ')') continue;
    const current = open.at(-1) ?? 0;
    own[current]?.push(statement.slice(from, index));
    if (char === '(') {
      levels.push({
        start: index + 1,
        end: statement.length,
        parent: current,
        text: '',
        negated: endsInNot(statement.slice(from, index)),
      });
      open.push(own.push([]) - 1);
    } else if (open.length > 1) {
      const closed = levels[current];
      if (closed) {
        closed.end = index;
        if (NEGATIVE_USE.test(statement.slice(index + 1))) closed.negated = true;
      }
      open.pop();
    }
    from = index + 1;
  }
  own[open.at(-1) ?? 0]?.push(statement.slice(from));
  return levels.map((level, index) => ({ ...level, text: own[index]?.join(' ') ?? '' }));
}

const isSubquery = (level: Level | undefined): boolean => /^\s*(?:select|with)\b/.test(level?.text ?? '');

/** Whether `level` is `scope` or nested in it. */
function isNestedIn(levels: readonly Level[], level: number, scope: number): boolean {
  for (let current = level; current >= 0; current = levels[current]?.parent ?? -1)
    if (current === scope) return true;
  return false;
}

/** The query a level belongs to: its innermost enclosing subquery, or the statement. */
function queryOf(levels: readonly Level[], level: number): number {
  let current = level;
  while (current > 0 && !isSubquery(levels[current])) current = levels[current]?.parent ?? 0;
  return current;
}

/** The innermost level a position stands in. */
function levelAt(levels: readonly Level[], position: number): number {
  let level = 0;
  levels.forEach((candidate, index) => {
    if (candidate.start <= position && position < candidate.end && isNestedIn(levels, index, level))
      level = index;
  });
  return level;
}

/** The query a position belongs to. */
const queryAt = (levels: readonly Level[], position: number): number =>
  queryOf(levels, levelAt(levels, position));

/**
 * Whether a condition on this level holds for every row of its query: neither
 * it nor an enclosing level up to its subquery holds an `or` or stands under
 * a `not`.
 */
function conjunctive(levels: readonly Level[], level: number): boolean {
  for (let current = level; current >= 0; current = levels[current]?.parent ?? -1) {
    if (/\bor\b/.test(levels[current]?.text ?? '')) return false;
    if (isSubquery(levels[current])) return true;
    if (levels[current]?.negated) return false;
  }
  return true;
}

/**
 * The names the query's own `a = b` equalities make equal to `name`, itself
 * included. A nested subquery may reuse an alias for its own rows, so its
 * equalities stay its own.
 */
function equalTo(levels: readonly Level[], query: number, name: string): Set<string> {
  const pairs = levels
    .filter((_, level) => queryOf(levels, level) === query && conjunctive(levels, level))
    .flatMap((level) =>
      [...tight(level.text).matchAll(/(?<![\w.])([a-z_][\w.]*)=([a-z_][\w.]*)(?![\w.])/g)].filter(
        // `not a = b` reads as `not (a = b)`.
        // `a = b is not true` reads as `(a = b) is not true`.
        (pair) =>
          !endsInNot(pair.input.slice(0, pair.index)) &&
          !NEGATIVE_USE.test(pair.input.slice(pair.index + pair[0].length)),
      ),
    );
  const equal = new Set([name]);
  for (let grown = true; grown; ) {
    grown = false;
    for (const [, left = '', right = ''] of pairs) {
      for (const [from, to] of [
        [left, right],
        [right, left],
      ] as const) {
        if (equal.has(from) && !equal.has(to)) {
          equal.add(to);
          grown = true;
        }
      }
    }
  }
  return equal;
}

/** Whether a query's own text names `alias` for the rows of a table it reads, after `from`, `join` or a comma. */
function declares(levels: readonly Level[], query: number, alias: string): boolean {
  const table = String.raw`(?:[a-z_]\w*\s*\.\s*)?[a-z_]\w*\s+(?:as\s+)?`;
  const named = new RegExp(String.raw`(?:\b(?:from|join)\s+(?:${table})?|,\s*${table})${alias}\b`);
  return levels.some((level, index) => queryOf(levels, index) === query && named.test(level.text));
}

/** Whether a query between `from` and its enclosing `to`, `to` excluded, names `alias` again. */
function shadowed(levels: readonly Level[], from: number, to: number, alias: string): boolean {
  for (let query = from; query >= 0 && query !== to; query = queryOf(levels, levels[query]?.parent ?? -1))
    if (declares(levels, query, alias)) return true;
  return false;
}

/**
 * Whether the call at `position` stands in a clause that filters rows: the
 * last clause keyword before it on its query's own level is `where`, `on`,
 * `having`, or PL/pgSQL's `if`, `elsif` or `while`, not a select list.
 */
function inFilterClause(statement: string, levels: readonly Level[], position: number): boolean {
  let level = levelAt(levels, position);
  let at = position;
  while (level > 0 && queryOf(levels, level) !== level) {
    at = (levels[level]?.start ?? 1) - 1;
    level = levels[level]?.parent ?? 0;
  }
  let depth = 0;
  const own = [...statement.slice(levels[level]?.start ?? 0, at)]
    .map((char) => {
      if (char === ')') depth -= 1;
      const kept = depth === 0 ? char : ' ';
      if (char === '(') depth += 1;
      return kept;
    })
    .join('');
  const clauses = [
    ...own.matchAll(
      /\b(select|from|where|on|having|group|order|limit|returning|into|values|set|if|elsif|while|then|else|when)\b/g,
    ),
  ];
  return ['where', 'on', 'having', 'if', 'elsif', 'while'].includes(clauses.at(-1)?.[1] ?? '');
}

/**
 * Whether a condition at `level` filters the rows of the enclosing `query`:
 * no `or` and no negation from it up to that query, across the subqueries
 * between, so a check inside `not exists (...)` or one branch of an `or`
 * filters nothing.
 */
function filtersUpTo(levels: readonly Level[], level: number, query: number): boolean {
  for (let current = level; current >= 0; current = levels[current]?.parent ?? -1) {
    if (/\bor\b/.test(levels[current]?.text ?? '')) return false;
    if (current === query) return true;
    if (levels[current]?.negated) return false;
  }
  return true;
}

/**
 * Where the statement reads a membership row that no predicate call asks
 * about. A call asks about the row when it stands in that row's query, nested in it or enclosing it: the
 * call's organization and person equal the row's organization_id and user_id,
 * and the call filters the query's rows, under no `or` or `not`. A query
 * keeps its own aliases, so a check in one subquery covers no row read in a
 * sibling, a nested query that names the alias again asks about its own rows,
 * and an enclosing query cannot see the row's alias.
 */
function rowsNotAskedAbout(statement: string, predicate: RegExp): number[] {
  const levels = parenLevels(statement);
  const calls = [...statement.matchAll(predicate)].flatMap((call) => {
    const [organization, person] = splitTopLevel(insideParentheses(statement, call.index + call[0].length));
    const inner = levelAt(levels, call.index);
    const end =
      call.index + call[0].length + insideParentheses(statement, call.index + call[0].length).length + 1;
    const filters =
      conjunctive(levels, inner) &&
      !endsInNot(statement.slice(0, call.index)) &&
      !NEGATIVE_USE.test(statement.slice(end));
    return organization && person && filters
      ? [
          {
            level: queryOf(levels, inner),
            inner,
            filtering: inFilterClause(statement, levels, call.index),
            organization: tight(organization),
            person: tight(person),
          },
        ]
      : [];
  });
  const unasked = [...statement.matchAll(MEMBERSHIP_READ)].filter((read) => {
    const query = queryAt(levels, read.index);
    const alias = read[1] && !NOT_AN_ALIAS.test(read[1]) ? read[1] : null;
    const column = (name: string): Set<string> => equalTo(levels, query, alias ? `${alias}.${name}` : name);
    const organizations = column('organization_id');
    const people = column('user_id');
    // A qualified argument names the row its call's scope sees: no query between them may name its alias again.
    // A call filters the row's query, or one nested in it, only from a filtering clause; an enclosing query's
    // select list may combine it with the read, as in `select check(...) and exists (...)`.
    const reaches = (level: number, inner: number, filtering: boolean, aliases: readonly string[]): boolean =>
      (filtering && level === query) ||
      (filtering &&
        isNestedIn(levels, level, query) &&
        filtersUpTo(levels, inner, query) &&
        !aliases.some((name) => shadowed(levels, level, query, name))) ||
      (level !== query &&
        isNestedIn(levels, query, level) &&
        !aliases.some((name) => shadowed(levels, query, level, name)));
    return !calls.some(
      ({ level, inner, filtering, organization, person }) =>
        reaches(
          level,
          inner,
          filtering,
          [organization, person].flatMap((name) => /^([a-z_]\w*)\.[a-z_]\w*$/.exec(name)?.slice(1, 2) ?? []),
        ) &&
        organizations.has(organization) &&
        people.has(person),
    );
  });
  return unasked.map((read) => read.index);
}

/** Every membership read that does not ask the predicate, by its function's signature, with what to call. */
export function uncheckedReads(functions: readonly DatabaseFunction[]): SqlCase[] {
  return functions.flatMap((fn) => {
    const problem = fn.isReadOnly
      ? 'cannot lock, as a stable function; ask app_private.p1_24_has_effective_access(organization, user) where it reads the membership'
      : 'reads a membership; ask app_private.effective_member_role(organization, user), or app_private.lock_member_actor(organization, actor, roles) where service_role runs it';
    let start = 0;
    return outsideQuotes(fn.body)
      .split(';')
      .flatMap((statement) => {
        const offset = start;
        start += statement.length + 1;
        return rowsNotAskedAbout(statement, fn.isReadOnly ? READ_ONLY_PREDICATE : LOCKING_PREDICATE).map(
          (index) => ({ fn, key: fn.signature, at: offset + index, problem }),
        );
      });
  });
}
