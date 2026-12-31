import { describe, expect, test } from 'bun:test';
import { publicationBase } from '../testing/publication/shrink-only-lists';
import {
  bodyTag,
  committedMigrations,
  type DatabaseFunction,
  insideParentheses,
  latestDatabaseFunctions,
  type Migration,
  outsideQuotes,
  withoutComments,
} from './database-functions';
import { uncheckedReads } from './effective-member-checks';
import { repositoryRoot } from './product-sources';
import { keysOf, migrationsAt, sqlReasonFindings } from './sql-reasons';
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
        published: migrationsAt(publicationBase(repositoryRoot)),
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

  test('a check covers only its own arm of a union, and an assignment is no equality', () => {
    const arm = (where: string): string =>
      `select member.user_id from public.organization_members member where ${where}`;
    const checked = 'app_private.p1_24_has_effective_access(member.organization_id, member.user_id)';
    const people = (body: string): string[] =>
      keysOf(
        uncheckedReads(
          planted(
            [
              'create function app_private.people(p_organization_id uuid, p_actor_id uuid) returns setof uuid',
              `language sql stable security definer set search_path = '' as $$ ${body} $$;`,
            ].join('\n'),
          ),
        ),
      );
    const flagged = ['app_private.people(uuid, uuid)'];
    for (const operator of ['union', 'union all', 'intersect', 'except']) {
      const arms = (first: string, second: string): string => `${arm(first)} ${operator} ${arm(second)}`;
      expect(people(arms(checked, "member.role = 'admin'")), operator).toEqual(flagged);
      expect(people(arms("member.role = 'admin'", checked)), operator).toEqual(flagged);
      expect(people(arms(checked, checked)), operator).toEqual([]);
      const nested = (sql: string): string => `select person.user_id from (${sql}) person`;
      expect(people(nested(arms(checked, "member.role = 'admin'"))), operator).toEqual(flagged);
      expect(people(nested(arms(checked, checked))), operator).toEqual([]);
    }
    // One arm's check does not filter the rows around the union.
    expect(
      people(arm(`exists (select 1 where ${checked} union select 1 from public.organizations)`)),
    ).toEqual(flagged);
    // A comparison in the select list keeps every row.
    expect(
      people(
        [
          'select member.user_id = p_actor_id, member.organization_id = p_organization_id',
          'from public.organization_members member',
          'where app_private.p1_24_has_effective_access(p_organization_id, p_actor_id)',
        ].join(' '),
      ),
    ).toEqual(flagged);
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
