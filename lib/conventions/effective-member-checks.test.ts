import { describe, expect, test } from 'bun:test';
import {
  bodyTag,
  committedMigrations,
  type DatabaseFunction,
  insideParentheses,
  latestDatabaseFunctions,
  type Migration,
  outsideQuotes,
  splitTopLevel,
  withoutComments,
} from './database-functions';
import { keysOf, type SqlCase, sqlReasonFindings } from './sql-reasons';
import uncheckedMemberReads from './unchecked-member-reads.json';

// Tier 1 and 2 for "a permission check sees suspension" (docs/technical/security.md,
// "Add a privileged function"; werk-flow/werkflow-planning#813). A suspended or
// ended member keeps their organization_members row and its role, so a check
// on the row alone admits them; a check of the access state without the
// access lifecycle's lock lets a suspension commit before the write.
// app_private.effective_member_role (Tier 1) reads both and holds both until
// commit. This test reads the latest committed definition of every function
// in public and app_private: each statement that reads public.organization_members
//
// - in a volatile function, asks app_private.effective_member_role or
//   app_private.lock_member_actor in the same statement;
// - in a stable or immutable function, which may not lock, asks
//   app_private.p1_24_has_effective_access or p1_24_effective_access_state.
//
// The predicate asks about the row read: its organization and person are the
// row's, or values the row's query sets them equal to, and the call stands in
// that query or one around it. An actor's check beside a count of other
// members' rows, or in a sibling subquery, checks none of them. The scan reads
// dollar-quoted bodies only, so a SQL-standard (BEGIN ATOMIC) body is refused.
//
// A guard that calls the predicate reads no membership itself, so it passes.
// Another read states its reason in the migration, as sql-reasons.ts says:
// `-- member-read: <reason> — <why>` directly above the statement. Functions
// older than the rule wait in unchecked-member-reads.json with their number of
// reads, which only falls (docs/technical/enforcement-ladder-backlog.md,
// "Effective member checks"). The scan sees no read in dynamic SQL or behind a view.

/** Reviewed reads older than the comments, by signature, with the migration they were judged on. Shrink only. */
const MEMBER_READ_EXEMPTIONS: Readonly<Record<string, string>> = {
  'app_private.effective_member_role(uuid, uuid)':
    '20271209090000: the predicate itself, which reads the row and the access state and holds both until commit',
  'app_private.p1_24_effective_access_state(uuid, uuid, timestamp with time zone)':
    '20260902092940: the access state the predicate asks; a missing membership row is what makes a removed member ended',
  'app_private.p1_24_has_prestart_access(uuid, uuid, timestamp with time zone)':
    '20260902092940: the prestart predicate: a person whose access has not started acts only on their own items (lib/org/self-service-context.ts)',
  'public.save_time_entry_block(uuid, uuid, uuid, bigint, jsonb, jsonb, jsonb, uuid[])':
    "20271222120020: the actor's role asks the predicate; the person's role is read only to refuse, and a suspended person keeps the role that decides who may change their time",
};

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
function within(levels: readonly Level[], level: number, scope: number): boolean {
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
    if (candidate.start <= position && position < candidate.end && within(levels, index, level))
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
        within(levels, level, query) &&
        filtersUpTo(levels, inner, query) &&
        !aliases.some((name) => shadowed(levels, level, query, name))) ||
      (level !== query &&
        within(levels, query, level) &&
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
function uncheckedReads(functions: readonly DatabaseFunction[]): SqlCase[] {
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

/** Migrations that define a function without a dollar-quoted body (BEGIN ATOMIC, RETURN, a string), which the scan cannot read. */
function unreadableBodies(migrations: readonly Migration[]): string[] {
  return migrations
    .filter(({ sql }) => {
      const text = withoutComments(sql);
      const code = outsideQuotes(text);
      return [...code.matchAll(/\bcreate\s+(?:or\s+replace\s+)?function\b[^(;]*\(/gi)].some((create) => {
        const start = create.index + create[0].length;
        const end = code.indexOf(';', start);
        const definition = text.slice(start, end < 0 ? undefined : end);
        return !bodyTag(definition, insideParentheses(definition, 0).length);
      });
    })
    .map(({ file }) => file);
}

const planted = (sql: string): DatabaseFunction[] => latestDatabaseFunctions([{ file: 'planted.sql', sql }]);

describe('every membership read asks the effective-access predicate', () => {
  test('a function reading organization_members asks app_private.effective_member_role', () => {
    const committed = latestDatabaseFunctions(committedMigrations());
    expect(
      sqlReasonFindings('member-read', committed, uncheckedReads(committed), {
        reviewed: MEMBER_READ_EXEMPTIONS,
        debt: uncheckedMemberReads,
      }),
      'A suspended member keeps the row and its role: check the member through app_private.effective_member_role (docs/technical/security.md, "Add a privileged function")',
    ).toEqual([]);
  });

  test('every function body is one the scan reads', () => {
    expect(
      unreadableBodies(committedMigrations()),
      'Write the function with a dollar-quoted body: the scan cannot read BEGIN ATOMIC',
    ).toEqual([]);
  });
});

// Each probe against the flagged code of a review finding and its fix.
describe('the probe catches the flagged code', () => {
  // werk-flow/werkflow-app#406: the profile lock admitted a suspended Admin or Büro member.
  const profileLock = (check: string): string =>
    [
      'create function app_private.lock_company_document_profile(p_organization_id uuid, p_actor_id uuid)',
      "returns public.company_document_profiles language plpgsql security invoker set search_path to '' as $$",
      'declare v_profile public.company_document_profiles;',
      'begin',
      `  ${check};`,
      "  if not found then raise exception 'not_authorized'; end if;",
      '  return v_profile;',
      'end; $$;',
    ].join('\n');

  test('a role check on the membership row fails, the predicate passes', () => {
    const offence = profileLock(
      [
        'perform 1 from public.organization_members member',
        '  where member.organization_id = p_organization_id and member.user_id = p_actor_id',
        "    and member.role = any (array['admin'::public.org_role, 'buero'::public.org_role])",
        '  for share',
      ].join('\n'),
    );
    expect(keysOf(uncheckedReads(planted(offence)))).toEqual([
      'app_private.lock_company_document_profile(uuid, uuid)',
    ]);
    const fixed = profileLock(
      "perform app_private.lock_member_actor(p_organization_id, p_actor_id, array['admin', 'buero']::public.org_role[])",
    );
    expect(keysOf(uncheckedReads(planted(fixed)))).toEqual([]);
  });

  test('the access state read without the lifecycle lock fails in a writer', () => {
    // The fix the review proposed: effective access, but a suspension may still commit before the write.
    const unlocked = profileLock(
      [
        'perform 1 from public.organization_members member',
        '  where member.organization_id = p_organization_id and member.user_id = p_actor_id',
        "    and member.role in ('admin', 'buero')",
        '    and app_private.p1_24_has_effective_access(member.organization_id, member.user_id)',
        '  for share',
      ].join('\n'),
    );
    expect(keysOf(uncheckedReads(planted(unlocked)))).toEqual([
      'app_private.lock_company_document_profile(uuid, uuid)',
    ]);
  });

  test('a membership check without a role fails too', () => {
    // werk-flow/werkflow-app#888: a write attempt's claim checked the row only.
    const claim = [
      'create function app_private.claim(p_organization_id uuid, p_actor_id uuid) returns boolean',
      "language plpgsql security definer set search_path = '' as $$ begin",
      '  if not exists (select 1 from public.organization_members member',
      '      where member.organization_id = p_organization_id and member.user_id = p_actor_id)',
      "  then raise exception 'not_authorized'; end if;",
      '  return true; end $$;',
    ].join('\n');
    expect(keysOf(uncheckedReads(planted(claim)))).toEqual(['app_private.claim(uuid, uuid)']);
  });

  test('another statement reading the membership raw fails beside a checked actor', () => {
    // werk-flow/werkflow-app#656: the last-holder count counted a suspended holder.
    const withdrawal = [
      'create function public.withdraw(p_organization_id uuid, p_actor_id uuid) returns integer',
      "language plpgsql security definer set search_path = '' as $$",
      'declare v_holders integer; begin',
      "  if app_private.effective_member_role(p_organization_id, p_actor_id) is distinct from 'admin' then",
      "    raise exception 'not_authorized'; end if;",
      '  select count(*) into v_holders from public.organization_members member',
      '    where member.organization_id = p_organization_id and member.user_id <> p_actor_id;',
      '  return v_holders; end $$;',
    ].join('\n');
    expect(keysOf(uncheckedReads(planted(withdrawal)))).toEqual(['public.withdraw(uuid, uuid)']);
  });

  test("the actor's check does not cover other members' rows in the same statement", () => {
    const count = (check: string): string =>
      [
        'create function app_private.holders(p_organization_id uuid, p_actor_id uuid) returns bigint',
        "language sql stable security definer set search_path = '' as $$",
        '  select count(*) from public.organization_members member',
        `    where member.organization_id = p_organization_id and ${check} $$;`,
      ].join('\n');
    expect(
      keysOf(
        uncheckedReads(
          planted(count('app_private.p1_24_has_effective_access(p_organization_id, p_actor_id)')),
        ),
      ),
    ).toEqual(['app_private.holders(uuid, uuid)']);
    expect(
      keysOf(
        uncheckedReads(
          planted(count('app_private.p1_24_has_effective_access(member.organization_id, member.user_id)')),
        ),
      ),
    ).toEqual([]);
    expect(
      keysOf(
        uncheckedReads(
          planted(
            count(
              'member.user_id = p_actor_id and app_private.p1_24_has_effective_access(p_organization_id, p_actor_id)',
            ),
          ),
        ),
      ),
    ).toEqual([]);
    // An equality beside an `or` constrains some rows only.
    expect(
      keysOf(
        uncheckedReads(
          planted(
            count(
              '(member.user_id = p_actor_id or app_private.p1_24_has_effective_access(p_organization_id, p_actor_id))',
            ),
          ),
        ),
      ),
    ).toEqual(['app_private.holders(uuid, uuid)']);
    // So does one grouped inside a branch of an `or`.
    expect(
      keysOf(
        uncheckedReads(
          planted(
            count(
              "((member.user_id = p_actor_id) or member.role = 'admin') and app_private.p1_24_has_effective_access(p_organization_id, p_actor_id)",
            ),
          ),
        ),
      ),
    ).toEqual(['app_private.holders(uuid, uuid)']);
    // A subquery's own equalities still hold beside an `or` outside it.
    expect(
      keysOf(
        uncheckedReads(
          planted(
            [
              'create function app_private.reviewer(p_organization_id uuid, p_actor_id uuid) returns boolean',
              "language sql stable security definer set search_path = '' as $$",
              '  select exists (select 1 from public.organization_members member',
              '    where member.organization_id = p_organization_id and member.user_id = p_actor_id',
              '      and app_private.p1_24_has_effective_access(p_organization_id, p_actor_id))',
              '  or p_actor_id is null $$;',
            ].join('\n'),
          ),
        ),
      ),
    ).toEqual([]);
    // A check in one subquery covers no row read in a sibling that reuses its alias.
    expect(
      keysOf(
        uncheckedReads(
          planted(
            [
              'create function app_private.siblings(p_organization_id uuid, p_actor_id uuid) returns boolean',
              "language sql stable security definer set search_path = '' as $$",
              '  select exists (select 1 from public.organization_members member',
              '    where member.organization_id = p_organization_id and member.user_id = p_actor_id',
              '      and app_private.p1_24_has_effective_access(p_organization_id, p_actor_id))',
              '  and exists (select 1 from public.employee_records delegator',
              '    join public.organization_members member',
              '      on member.organization_id = delegator.organization_id and member.user_id = delegator.user_id',
              "    where member.role = 'admin') $$;",
            ].join('\n'),
          ),
        ),
      ),
    ).toEqual(['app_private.siblings(uuid, uuid)']);
    // Nor does a nested subquery that reuses the alias for the actor's own row.
    expect(
      keysOf(
        uncheckedReads(
          planted(
            [
              'create function app_private.managers(p_organization_id uuid, p_actor_id uuid) returns bigint',
              "language sql stable security definer set search_path = '' as $$",
              '  select count(*) from public.organization_members member',
              "  where member.organization_id = p_organization_id and member.role in ('admin', 'buero')",
              '    and exists (select 1 from public.organization_members member',
              '      where member.organization_id = p_organization_id and member.user_id = p_actor_id',
              '        and app_private.p1_24_has_effective_access(p_organization_id, p_actor_id)) $$;',
            ].join('\n'),
          ),
        ),
      ),
    ).toEqual(['app_private.managers(uuid, uuid)']);
    // A negated equality binds nothing: the actor's check covers the other members' rows.
    for (const negated of ['not (member.user_id = p_actor_id)', 'not member.user_id = p_actor_id'])
      expect(
        keysOf(
          uncheckedReads(
            planted(
              count(`${negated} and app_private.p1_24_has_effective_access(p_organization_id, p_actor_id)`),
            ),
          ),
        ),
      ).toEqual(['app_private.holders(uuid, uuid)']);
    // The predicate filters the rows only beside `and`, not as one branch of an `or` or under `not`.
    for (const loose of [
      "(member.role = 'admin' or app_private.p1_24_has_effective_access(member.organization_id, member.user_id))",
      'not app_private.p1_24_has_effective_access(member.organization_id, member.user_id)',
    ])
      expect(keysOf(uncheckedReads(planted(count(loose))))).toEqual(['app_private.holders(uuid, uuid)']);
    expect(
      keysOf(
        uncheckedReads(
          planted(
            count(
              "member.role = 'admin' and app_private.p1_24_has_effective_access(member.organization_id, member.user_id)",
            ),
          ),
        ),
      ),
    ).toEqual([]);
    // A nested query that names the alias again asks about its own rows, not the outer ones.
    const nested = (inner: string): string =>
      [
        'create function app_private.shadowed(p_organization_id uuid) returns bigint',
        "language sql stable security definer set search_path = '' as $$",
        '  select count(*) from public.organization_members member',
        `  where member.organization_id = p_organization_id and exists (select 1 from ${inner}`,
        '    where app_private.p1_24_has_effective_access(member.organization_id, member.user_id)) $$;',
      ].join('\n');
    expect(keysOf(uncheckedReads(planted(nested('public.organization_members member'))))).toEqual([
      'app_private.shadowed(uuid)',
    ]);
    expect(keysOf(uncheckedReads(planted(nested('public.employee_records record'))))).toEqual([]);
    // A truth test that keeps the rows where the check fails filters nothing.
    for (const negative of [
      'app_private.p1_24_has_effective_access(member.organization_id, member.user_id) is false',
      'app_private.p1_24_has_effective_access(member.organization_id, member.user_id) is not true',
      '(member.user_id = p_actor_id) is not true and app_private.p1_24_has_effective_access(p_organization_id, p_actor_id)',
    ])
      expect(keysOf(uncheckedReads(planted(count(negative))))).toEqual(['app_private.holders(uuid, uuid)']);
    // A check in a select list filters nothing.
    expect(
      keysOf(
        uncheckedReads(
          planted(
            [
              'create function app_private.listed(p_organization_id uuid) returns boolean',
              "language sql stable security definer set search_path = '' as $$",
              '  select exists (select app_private.p1_24_has_effective_access(member.organization_id, member.user_id)',
              "    from public.organization_members as member where member.role = 'admin') $$;",
            ].join('\n'),
          ),
        ),
      ),
    ).toEqual(['app_private.listed(uuid)']);
    // A nested check covers the outer rows only where the nested query filters them.
    for (const around of ['p_actor_id is null or exists', 'not exists'])
      expect(
        keysOf(
          uncheckedReads(
            planted(
              count(
                `${around} (select 1 where app_private.p1_24_has_effective_access(member.organization_id, member.user_id))`,
              ),
            ),
          ),
        ),
      ).toEqual(['app_private.holders(uuid, uuid)']);
    expect(
      keysOf(
        uncheckedReads(
          planted(
            count(
              'exists (select 1 where app_private.p1_24_has_effective_access(member.organization_id, member.user_id))',
            ),
          ),
        ),
      ),
    ).toEqual([]);
    // A comma-separated source names the alias again too.
    expect(
      keysOf(
        uncheckedReads(planted(nested('public.employee_records record, public.employee_records member'))),
      ),
    ).toEqual(['app_private.shadowed(uuid)']);
    // An enclosing check's alias is not the one the nested read's equalities name.
    expect(
      keysOf(
        uncheckedReads(
          planted(
            [
              'create function app_private.subjects(p_organization_id uuid) returns bigint',
              "language sql stable security definer set search_path = '' as $$",
              '  select count(*) from public.employee_records subject',
              '  where app_private.p1_24_has_effective_access(subject.organization_id, subject.user_id)',
              '    and exists (select 1 from public.organization_members member',
              '      join public.employee_records subject',
              '        on member.organization_id = subject.organization_id and member.user_id = subject.user_id) $$;',
            ].join('\n'),
          ),
        ),
      ),
    ).toEqual(['app_private.subjects(uuid)']);
    // The access of the row's person in another organization says nothing of this one.
    expect(
      keysOf(
        uncheckedReads(planted(count('app_private.p1_24_has_effective_access(p_actor_id, member.user_id)'))),
      ),
    ).toEqual(['app_private.holders(uuid, uuid)']);
  });

  test('an ALTER FUNCTION that changes the volatility decides which predicate the body needs', () => {
    const reader = (volatility: string): string =>
      [
        `create function app_private.reader(p_organization_id uuid, p_user_id uuid) returns boolean language sql ${volatility}`,
        "security definer set search_path = '' as $$",
        '  select exists (select 1 from public.organization_members member',
        '    where member.organization_id = p_organization_id and member.user_id = p_user_id',
        '      and app_private.p1_24_has_effective_access(member.organization_id, member.user_id)) $$;',
      ].join('\n');
    const alter = (volatility: string): string =>
      `\nalter function app_private.reader(uuid, uuid) ${volatility} security definer;`;
    const flagged = (sql: string): string[] => keysOf(uncheckedReads(planted(sql)));
    expect(flagged(reader('volatile'))).toEqual(['app_private.reader(uuid, uuid)']);
    expect(flagged(reader('stable') + alter('volatile'))).toEqual(['app_private.reader(uuid, uuid)']);
    expect(flagged(reader('stable'))).toEqual([]);
    expect(flagged(reader('volatile') + alter('stable'))).toEqual([]);
    // Without a list the unique name picks the function; a quoted `;` or a new name is no volatility.
    expect(flagged(`${reader('volatile')}\nalter function app_private.reader stable;`)).toEqual([]);
    expect(
      flagged(
        `${reader('volatile')}\nalter function app_private.reader(uuid, uuid) set application_name to 'stable;x' volatile;`,
      ),
    ).toEqual(['app_private.reader(uuid, uuid)']);
    expect(
      flagged(`${reader('volatile')}\nalter function app_private.reader(uuid, uuid) rename to stable;`),
    ).toEqual(['app_private.stable(uuid, uuid)']);
  });

  test('a spaced schema name counts, and a body that is not dollar-quoted is refused', () => {
    const spaced = [
      'create function app_private.spaced(p_organization_id uuid) returns bigint',
      "language sql stable set search_path = '' as $$",
      '  select count(*) from public . organization_members where organization_id = p_organization_id $$;',
    ].join('\n');
    expect(keysOf(uncheckedReads(planted(spaced)))).toEqual(['app_private.spaced(uuid)']);
    const atomic = [
      '-- begin atomic in a comment is no body',
      'create function app_private.atomic(p_organization_id uuid) returns bigint language sql stable',
      'begin atomic select count(*) from public.organization_members where organization_id = p_organization_id; end;',
    ].join('\n');
    expect(unreadableBodies([{ file: 'planted.sql', sql: atomic }])).toEqual(['planted.sql']);
    expect(unreadableBodies([{ file: 'planted.sql', sql: '-- begin atomic\nselect 1;' }])).toEqual([]);
    const commented = atomic.replace('begin atomic', 'begin /* a comment */ atomic');
    expect(unreadableBodies([{ file: 'planted.sql', sql: commented }])).toEqual(['planted.sql']);
    const returned = [
      'create function app_private.returned(p_organization_id uuid) returns bigint language sql stable',
      'return (select count(*) from public.organization_members where organization_id = p_organization_id);',
    ].join('\n');
    expect(unreadableBodies([{ file: 'planted.sql', sql: returned }])).toEqual(['planted.sql']);
    // A dollar-quoted parameter default is no body.
    const defaulted = returned.replace(
      '(p_organization_id uuid)',
      '(p_organization_id uuid, p_role text default $$admin$$)',
    );
    expect(unreadableBodies([{ file: 'planted.sql', sql: defaulted }])).toEqual(['planted.sql']);
    expect(planted(defaulted)).toEqual([]);
    // Nor is the next function's body.
    expect(
      planted(
        `${returned}\ncreate function app_private.next() returns int language sql as $$ select 1 $$;`,
      ).map((fn) => fn.name),
    ).toEqual(['app_private.next']);
  });

  test('a stable reader passes with effective access, a bare table name counts, and a string reads nothing', () => {
    const sql = [
      'create function app_private.is_manager(p_organization_id uuid, p_user_id uuid) returns boolean',
      "language sql stable security definer set search_path = '' as $$",
      '  select exists (select 1 from public.organization_members member',
      '    where member.organization_id = p_organization_id and member.user_id = p_user_id',
      '      and app_private.p1_24_has_effective_access(member.organization_id, member.user_id)) $$;',
      'create function app_private.is_member(p_organization_id uuid, p_user_id uuid) returns boolean',
      "language sql security definer set search_path = '' as $$",
      '  select exists (select 1 from public.organization_members member',
      '    where member.organization_id = p_organization_id and member.user_id = p_user_id) $$ stable;',
      'create function app_private.bare(p_organization_id uuid, p_user_id uuid) returns void',
      'language plpgsql security definer set search_path = public as $$ begin',
      '  perform 1 from organization_members where organization_id = p_organization_id and user_id = p_user_id; end $$;',
      'create function public.note() returns void language plpgsql as $$ begin',
      "  raise notice 'select 1 from public.organization_members'; end $$;",
    ].join('\n');
    expect(keysOf(uncheckedReads(planted(sql)))).toEqual([
      'app_private.is_member(uuid, uuid)',
      'app_private.bare(uuid, uuid)',
    ]);
  });
});
