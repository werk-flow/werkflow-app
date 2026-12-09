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
// The predicate asks about the row read: its person is the row's user_id, or
// a value the statement sets the row's user_id equal to. An actor's check
// beside a count of other members' rows checks none of them. The scan reads
// dollar-quoted bodies only, so a SQL-standard (BEGIN ATOMIC) body is refused.
//
// A guard that calls the predicate reads no membership itself, so it passes.
// Functions older than the rule wait in unchecked-member-reads.json, which
// only shrinks (docs/technical/enforcement-ladder-backlog.md, "Effective
// member checks").

/** Reviewed functions that read the membership table without the predicate, by signature, with the reason. Shrink only. */
const MEMBER_READ_EXEMPTIONS: Readonly<Record<string, string>> = {
  'app_private.effective_member_role(uuid, uuid)': 'the predicate itself',
  'app_private.p1_24_effective_access_state(uuid, uuid, timestamp with time zone)':
    'the access state the predicate asks; a missing membership row is what makes a removed member ended',
  'app_private.p1_24_has_prestart_access(uuid, uuid, timestamp with time zone)':
    'the prestart predicate: a person whose access has not started acts only on their own items (lib/org/self-service-context.ts)',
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

/** The organization and person arguments of each predicate call in the statement. */
function askedMembers(statement: string, predicate: RegExp): { organization: string; person: string }[] {
  return [...statement.matchAll(predicate)].flatMap((call) => {
    const [organization, person] = splitTopLevel(insideParentheses(statement, call.index + call[0].length));
    return organization && person ? [{ organization: tight(organization), person: tight(person) }] : [];
  });
}

/**
 * The parenthesis levels of the text, each with its nested groups blanked, that
 * neither hold an `or` themselves nor sit inside a level that does. A subquery
 * filters its own rows, so an `or` around it does not reach its equalities.
 */
function conjunctiveLevels(text: string): string[] {
  const own: string[][] = [[]];
  const parent: number[] = [-1];
  const open = [0];
  let from = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char !== '(' && char !== ')') continue;
    own[open.at(-1) ?? 0]?.push(text.slice(from, index));
    if (char === '(') {
      parent.push(open.at(-1) ?? 0);
      open.push(own.push([]) - 1);
    } else if (open.length > 1) open.pop();
    from = index + 1;
  }
  own[open.at(-1) ?? 0]?.push(text.slice(from));
  const texts = own.map((parts) => parts.join(' '));
  const disjunctive = (level: number): boolean =>
    level >= 0 &&
    (/\bor\b/.test(texts[level] ?? '') ||
      (!/^\s*(?:select|with)\b/.test(texts[level] ?? '') && disjunctive(parent[level] ?? -1)));
  return texts.filter((_, level) => !disjunctive(level));
}

/**
 * The names an `a = b` in the statement makes equal to `name`, itself included.
 * An equality under an `or`, on its level or an enclosing one, may hold for some rows only, so it counts for none.
 */
function equalTo(statement: string, name: string): Set<string> {
  const pairs = conjunctiveLevels(statement).flatMap((level) => [
    ...tight(level).matchAll(/(?<![\w.])([a-z_][\w.]*)=([a-z_][\w.]*)(?![\w.])/g),
  ]);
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

/** Whether a predicate call in the statement asks about each membership row it reads: that row's organization and person. */
function asksAboutEveryRow(statement: string, predicate: RegExp): boolean {
  const asked = askedMembers(statement, predicate);
  return [...statement.matchAll(MEMBERSHIP_READ)].every((read) => {
    const alias = read[1] && !NOT_AN_ALIAS.test(read[1]) ? read[1] : null;
    const column = (name: string): Set<string> => equalTo(statement, alias ? `${alias}.${name}` : name);
    const organizations = column('organization_id');
    const people = column('user_id');
    return asked.some(({ organization, person }) => organizations.has(organization) && people.has(person));
  });
}

/** Functions with a membership read that does not ask the predicate, keyed by signature, with what to call. */
function uncheckedReads(functions: readonly DatabaseFunction[]): Map<string, string> {
  const problems = new Map<string, string>();
  for (const fn of functions) {
    const predicate = fn.isReadOnly ? READ_ONLY_PREDICATE : LOCKING_PREDICATE;
    const unchecked = outsideQuotes(fn.body)
      .split(';')
      .some((statement) => !asksAboutEveryRow(statement, predicate));
    if (!unchecked) continue;
    problems.set(
      fn.signature,
      fn.isReadOnly
        ? `${fn.file}: a stable function cannot lock; ask app_private.p1_24_has_effective_access(organization, user) where it reads the membership`
        : `${fn.file}: ask app_private.effective_member_role(organization, user), or app_private.lock_member_actor(organization, actor, roles) where service_role runs it`,
    );
  }
  return problems;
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
    const problems = uncheckedReads(latestDatabaseFunctions(committedMigrations()));
    const waiting = new Set<string>(uncheckedMemberReads);
    const unexplained = [...problems].filter(
      ([signature]) => !waiting.has(signature) && !(signature in MEMBER_READ_EXEMPTIONS),
    );
    expect(
      unexplained.map(([signature, problem]) => `${signature}: ${problem}`),
      'A suspended member keeps the row and its role: check the member through app_private.effective_member_role (docs/technical/security.md, "Add a privileged function")',
    ).toEqual([]);
    const stale = [...waiting, ...Object.keys(MEMBER_READ_EXEMPTIONS)].filter(
      (signature) => !problems.has(signature),
    );
    expect(stale, 'A function now asks the predicate: delete it from unchecked-member-reads.json').toEqual(
      [],
    );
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
    expect([...uncheckedReads(planted(offence)).keys()]).toEqual([
      'app_private.lock_company_document_profile(uuid, uuid)',
    ]);
    const fixed = profileLock(
      "perform app_private.lock_member_actor(p_organization_id, p_actor_id, array['admin', 'buero']::public.org_role[])",
    );
    expect([...uncheckedReads(planted(fixed)).keys()]).toEqual([]);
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
    expect([...uncheckedReads(planted(unlocked)).keys()]).toEqual([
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
    expect([...uncheckedReads(planted(claim)).keys()]).toEqual(['app_private.claim(uuid, uuid)']);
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
    expect([...uncheckedReads(planted(withdrawal)).keys()]).toEqual(['public.withdraw(uuid, uuid)']);
  });

  test("the actor's check does not cover other members' rows in the same statement", () => {
    const count = (check: string): string =>
      [
        'create function app_private.holders(p_organization_id uuid, p_actor_id uuid) returns bigint',
        "language sql stable security definer set search_path = '' as $$",
        '  select count(*) from public.organization_members member',
        `    where member.organization_id = p_organization_id and ${check} $$;`,
      ].join('\n');
    expect([
      ...uncheckedReads(
        planted(count('app_private.p1_24_has_effective_access(p_organization_id, p_actor_id)')),
      ).keys(),
    ]).toEqual(['app_private.holders(uuid, uuid)']);
    expect([
      ...uncheckedReads(
        planted(count('app_private.p1_24_has_effective_access(member.organization_id, member.user_id)')),
      ).keys(),
    ]).toEqual([]);
    expect([
      ...uncheckedReads(
        planted(
          count(
            'member.user_id = p_actor_id and app_private.p1_24_has_effective_access(p_organization_id, p_actor_id)',
          ),
        ),
      ).keys(),
    ]).toEqual([]);
    // An equality beside an `or` constrains some rows only.
    expect([
      ...uncheckedReads(
        planted(
          count(
            '(member.user_id = p_actor_id or app_private.p1_24_has_effective_access(p_organization_id, p_actor_id))',
          ),
        ),
      ).keys(),
    ]).toEqual(['app_private.holders(uuid, uuid)']);
    // So does one grouped inside a branch of an `or`.
    expect([
      ...uncheckedReads(
        planted(
          count(
            "((member.user_id = p_actor_id) or member.role = 'admin') and app_private.p1_24_has_effective_access(p_organization_id, p_actor_id)",
          ),
        ),
      ).keys(),
    ]).toEqual(['app_private.holders(uuid, uuid)']);
    // A subquery's own equalities still hold beside an `or` outside it.
    expect([
      ...uncheckedReads(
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
      ).keys(),
    ]).toEqual([]);
    // The access of the row's person in another organization says nothing of this one.
    expect([
      ...uncheckedReads(
        planted(count('app_private.p1_24_has_effective_access(p_actor_id, member.user_id)')),
      ).keys(),
    ]).toEqual(['app_private.holders(uuid, uuid)']);
  });

  test('a spaced schema name counts, and a body that is not dollar-quoted is refused', () => {
    const spaced = [
      'create function app_private.spaced(p_organization_id uuid) returns bigint',
      "language sql stable set search_path = '' as $$",
      '  select count(*) from public . organization_members where organization_id = p_organization_id $$;',
    ].join('\n');
    expect([...uncheckedReads(planted(spaced)).keys()]).toEqual(['app_private.spaced(uuid)']);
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
    expect([...uncheckedReads(planted(sql)).keys()]).toEqual([
      'app_private.is_member(uuid, uuid)',
      'app_private.bare(uuid, uuid)',
    ]);
  });
});
