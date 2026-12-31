// Rule test: a database function's exception states its reason beside the statement (sql-reasons.ts).
// The rules are in database-function-races.test.ts and effective-member-checks.test.ts.
import { describe, expect, test } from 'bun:test';
import { publicationBase } from '../testing/publication/shrink-only-lists';
import { unclaimedAttempts, unguardedVersionBumps } from './database-function-races';
import {
  committedMigrations,
  type DatabaseFunction,
  latestDatabaseFunctions,
  type Migration,
  type SqlReasonRule,
  strayReasons,
} from './database-functions';
import { unlockedStateDecisions } from './database-state-reads';
import { uncheckedReads } from './effective-member-checks';
import { repositoryRoot } from './product-sources';
import { migrationsAt, type SqlCase, sqlReasonFindings } from './sql-reasons';

const SCANS: Readonly<Record<SqlReasonRule, (functions: readonly DatabaseFunction[]) => SqlCase[]>> = {
  'member-read': uncheckedReads,
  'retry-key': unclaimedAttempts,
  'state-read': unlockedStateDecisions,
  'version-bump': unguardedVersionBumps,
};

type Accepted = NonNullable<Parameters<typeof sqlReasonFindings>[3]>;
const OLD = '20260101000000';
const NEW = '20260202000000';
const published = new Set([OLD]);

/** Each text is a migration, the first one already on `main`. */
const migrations = (texts: readonly string[]): Migration[] =>
  texts.map((sql, index) => ({
    file: `supabase/migrations/${index === 0 ? OLD : NEW}_planted.sql`,
    sql,
  }));
const check = (rule: SqlReasonRule, texts: readonly string[], accepted: Accepted = {}): string[] => {
  const functions = latestDatabaseFunctions(migrations(texts));
  const findings = sqlReasonFindings(rule, functions, SCANS[rule](functions), { published, ...accepted });
  return [...findings, ...strayReasons(migrations(texts)).map((place) => `${place} belongs to no function`)];
};

const WHY = 'the planted case is right for a reason of enough length';
const MEMBER = `-- member-read: refuses-only — ${WHY}`;
const READ = 'perform 1 from public.organization_members m where m.user_id = p_id;';
const member = (body: string, name = 'public.f', parameters = 'p_id uuid'): string =>
  `create or replace function ${name}(${parameters}) returns void language plpgsql as $$ begin\n${body}\nend $$;`;
const CHECKED = 'perform app_private.effective_member_role(p_organization_id, p_id);';

test('every reason of a migration belongs to the function it stands in', () => {
  expect(strayReasons(committedMigrations())).toEqual([]);
  expect(migrationsAt(publicationBase(repositoryRoot)).size).toBeGreaterThan(500);
});

describe('a member read', () => {
  const refused = (texts: readonly string[], accepted?: Accepted): number =>
    check('member-read', texts, accepted).length;

  test('is found in every way ordinary SQL writes it', () => {
    for (const body of [
      READ,
      READ.toUpperCase(),
      READ.replace('public.organization_members', '"public"."organization_members"'),
      `v_role := coalesce((select m.role from public.organization_members m where m.user_id = p_id), 'employee');`,
      `if exists (select 1 from public.organization_members m where m.user_id = p_id) then return; end if;`,
      `for v_row in select m.role from public.organization_members m loop null; end loop;`,
      // The predicate named in a comment asks nothing.
      `-- app_private.effective_member_role(m.organization_id, m.user_id)\n${READ}`,
    ])
      expect(refused([member(body)]), body).toBe(1);
    expect(refused([member(CHECKED)])).toBe(0);
  });

  test('is judged per overload, in its helper, and in the last definition', () => {
    const overloads = `${member(READ)}\n${member(CHECKED, 'public.f', 'p_id uuid, p_note text')}`;
    expect(check('member-read', [overloads])).toEqual([expect.stringMatching(/^public\.f\(uuid\) in /)]);
    const helper = `${member(READ, 'app_private.helper')}\n${member('perform app_private.helper(p_id);')}`;
    expect(check('member-read', [helper])).toEqual([
      expect.stringMatching(/^app_private\.helper\(uuid\) in /),
    ]);
    expect(refused([`${member(CHECKED)}\n${member(READ)}`])).toBe(1);
    expect(refused([`${member(READ)}\n${member(CHECKED)}`])).toBe(0);
  });

  test('beyond the known number of a function is refused, and so is a number too high', () => {
    const debt = { 'public.f(uuid)': 1 };
    expect(check('member-read', [member(READ)], { debt })).toEqual([]);
    // A new definition may keep its debt, but neither add to it nor leave it recorded once it is gone.
    expect(check('member-read', [member(READ), member(`perform 2;\n${READ}`)], { debt })).toEqual([]);
    expect(check('member-read', [member(READ), member(`${READ}\n${READ}`)], { debt })).toEqual([
      expect.stringContaining('(2 cases, 1 known)'),
    ]);
    expect(check('member-read', [member(READ), member(CHECKED)], { debt })).toEqual([
      'public.f(uuid) has 0 open member-read cases, not 1: lower or delete its entry',
    ]);
    expect(refused([member(READ), member(`${READ}\n${MEMBER}\n${READ}`)], { debt })).toBe(0);
    // A renamed function takes no debt with it.
    expect(refused([member(READ), 'alter function public.f(uuid) rename to g;'], { debt })).toBe(2);
    expect(refused([member(READ)], { debt: { ...debt, 'public.gone(uuid)': 1 } })).toBe(1);
    expect(refused([member(READ)], { debt: {} })).toBe(1);
  });

  test('stays unseen in dynamic SQL and behind a view (enforcement-ladder-backlog.md)', () => {
    expect(refused([member("execute 'select 1 from public.organization_members';")])).toBe(0);
    expect(refused([member('perform 1 from public.member_overview m where m.user_id = p_id;')])).toBe(0);
  });
});

describe('a reason', () => {
  const problems = (body: string): string[] => check('member-read', [member(body)]);

  test('directly above the statement excuses one case', () => {
    expect(problems(`${MEMBER}\n${READ}`)).toEqual([]);
    expect(problems(`if p_id is not null then\n  ${MEMBER}\n  ${READ}\nend if;`)).toEqual([]);
    expect(problems(`${MEMBER}\n-- Another note may stand between them.\n${READ}`)).toEqual([]);
    expect(problems(`${MEMBER}\n${READ}\n${MEMBER}\n${READ}`)).toEqual([]);
    // The second case needs its own.
    expect(problems(`${MEMBER}\n${READ}\n${READ}`)).toHaveLength(1);
    const both = `perform (select 1 from public.organization_members), (select 2 from public.organization_members);`;
    expect(problems(`${MEMBER}\n${both}`)).toHaveLength(1);
    expect(problems(`${MEMBER}\n${MEMBER}\n${both}`)).toEqual([]);
    // A CASE expression before the case is part of its statement; a CASE statement opens new ones.
    const role = `case when m.role = 'admin' then 1 else 0 end`;
    for (const body of [
      `perform ${role} from public.organization_members m;`,
      `for v_n in 1..${role.replace('m.role', 'v_role')} loop\n${MEMBER}\n${READ}\nend loop;`,
      `case when p_id is null then\n${MEMBER}\n${READ}\nelse perform 1; end case;`,
      // A loop's header is a statement of its own.
      `for v_n in select id from public.jobs loop\n${MEMBER}\n${READ}\nend loop;`,
      `perform 1;\n${MEMBER}\nif ${role.replace('m.role', 'v_role')} = 1 and exists (select 1 from public.organization_members) then return; end if;`,
    ])
      expect(problems(body.includes(MEMBER) ? body : `${MEMBER}\n${body}`), body).toEqual([]);
    // Quoted names before the case do not move it.
    expect(problems(`perform "a"."b", "c"."d";\n${MEMBER}\n${READ}`)).toEqual([]);
  });

  test('anywhere else excuses nothing and is refused itself', () => {
    for (const body of [
      `${MEMBER}\nperform 1;\n${READ}`,
      `${MEMBER}\nif p_id is null then ${READ} end if;`,
      `${MEMBER}\nfor v_n in select id from public.jobs loop ${READ} end loop;`,
      `${MEMBER}\n\n${READ}`,
      `perform 1; ${MEMBER}\n${READ}`,
      `${READ} ${MEMBER}`,
      `perform 1\n${MEMBER}\nfrom public.organization_members;`,
      `case when p_id is null then perform 1; else perform 2;\n${MEMBER}\nend case; ${READ}`,
      `perform '\n${MEMBER}\n';\n${READ}`,
      `perform $q$\n${MEMBER}\n${READ}$q$;\n${READ}`,
      `/*\n${MEMBER}\n*/\n${READ}`,
    ])
      expect(problems(body), body).toHaveLength(2);
    const excused = member(`${MEMBER}\n${READ}`);
    expect(problems(`${MEMBER}\n${CHECKED}`)).toHaveLength(1);
    // Above the function, above another statement, or in a definition the same migration replaces.
    expect(check('member-read', [`${MEMBER}\n${member(READ)}`])).toHaveLength(2);
    expect(check('member-read', [`${MEMBER}\nselect 1;\n${excused}`])).toHaveLength(1);
    expect(check('member-read', [`${excused}\n${member(CHECKED)}`])).toHaveLength(1);
  });

  test('is one of the set and says why', () => {
    expect(problems(`${MEMBER.replace('refuses-only', 'fine')}\n${READ}`)[0]).toContain(
      'has the unknown member-read reason "fine"',
    );
    expect(problems(`-- member-read: refuses-only — it is fine\n${READ}`)[0]).toContain('30 or more');
    expect(problems(`-- member-read: refuses-only\n${READ}`)[0]).toContain('30 or more');
    // Another rule's reason excuses nothing here.
    expect(check('member-read', [member(`-- state-read: final-state — ${WHY}\n${READ}`)])).toHaveLength(1);
  });

  test('ends with its definition: a new body or another volatility states it again', () => {
    const excused = member(`${MEMBER}\n${READ}`);
    expect(check('member-read', [excused, excused])).toEqual([]);
    expect(check('member-read', [excused, member(READ)])).toHaveLength(1);
    expect(check('member-read', [excused, 'alter function public.f(uuid) stable;'])).toEqual([
      expect.stringContaining(`${NEW}_planted.sql cannot lock`),
    ]);
    for (const same of ['owner to postgres', 'volatile'])
      expect(check('member-read', [excused, `alter function public.f(uuid) ${same};`]), same).toEqual([]);
  });
});

describe('a reviewed entry', () => {
  const entry = (text: string, key = 'public.f(uuid)'): Accepted => ({ reviewed: { [key]: text } });
  const good = entry(`${OLD}: ${WHY}`);

  test('excuses the definition of the one migration it names', () => {
    expect(check('member-read', [member(READ)], good)).toEqual([]);
    for (const texts of [
      [member(READ), member(READ)],
      [member(READ), member(CHECKED)],
      [member(READ), 'alter function public.f(uuid) stable;'],
    ])
      expect(check('member-read', texts, good)[0], texts[1]).toContain(`excuses nothing that ${OLD} defines`);
    expect(check('member-read', [member(READ), member(`${MEMBER}\n${READ}`)], good)).toHaveLength(1);
  });

  test('is refused for a new migration, an unknown function and a missing reason', () => {
    const first = (texts: readonly string[], accepted: Accepted): string =>
      check('member-read', texts, accepted)[0] ?? '';
    expect(first([member(CHECKED), member(READ)], entry(`${NEW}: ${WHY}`))).toContain('main does not have');
    expect(first([member(READ)], entry(WHY))).toContain('names no migration');
    expect(first([member(READ)], entry(`${OLD}: reviewed`))).toContain('30 or more');
    expect(first([member(READ)], entry(`${OLD}: ${WHY}`, 'public.gone(uuid)'))).toContain('excuses nothing');
    expect(check('member-read', [member(READ)], { reviewed: {} })).toHaveLength(1);
  });

  test('a scan that read no function never passes', () => {
    expect(sqlReasonFindings('member-read', [], [])).toEqual(['the member-read scan read no function']);
  });
});

test('each version bump needs its own reason, also in an overload', () => {
  const REASON = `-- version-bump: serialized — ${WHY}`;
  const BUMP = 'update public.plans set version = version + 1 where id = p_id;';
  expect(check('version-bump', [member(`${REASON}\n${BUMP}`)])).toEqual([]);
  expect(check('version-bump', [member(`${REASON}\n${BUMP}\n${BUMP}`)])).toHaveLength(1);
  const overload = member(BUMP, 'public.f', 'p_id uuid, p_note text');
  expect(check('version-bump', [`${member(`${REASON}\n${BUMP}`)}\n${overload}`])).toEqual([
    expect.stringMatching(/^public\.f\(uuid, text\)::plans in /),
  ]);
  const reviewed = { 'public.f(uuid)::plans': `${OLD}: ${WHY}` };
  expect(check('version-bump', [`${member(BUMP)}\n${overload}`], { reviewed })).toHaveLength(1);
});

test('a retry key states its reason above the function', () => {
  const REASON = `-- retry-key: read-only — ${WHY}`;
  const keyed = member('perform 1;', 'public.f', 'p_attempt_key uuid');
  expect(check('retry-key', [keyed])).toHaveLength(1);
  expect(check('retry-key', [`${REASON}\n${keyed}`])).toEqual([]);
  expect(check('retry-key', [`${REASON}\n\n${keyed}`])).toHaveLength(2);
  expect(check('retry-key', [keyed.replace('perform 1;', `${REASON}\nperform 1;`)])).toHaveLength(2);
  expect(check('retry-key', [`${REASON}\n${keyed}\n${keyed.replace('public.f', 'public.g')}`])).toHaveLength(
    1,
  );
  expect(check('retry-key', [keyed, keyed], { debt: { 'public.f(uuid)': 1 } })).toEqual([]);
  // A claim named in a comment claims nothing, and a key inside a JSON argument stays unseen.
  const comment = "-- perform app_private.claim_write_attempt(p_o, p_a, p_attempt_key, 'f', '{}');\n";
  expect(check('retry-key', [keyed.replace('perform 1;', `${comment}perform 1;`)])).toHaveLength(1);
  expect(
    check('retry-key', [member("perform p_input ->> 'attemptKey';", 'public.f', 'p_input jsonb')]),
  ).toEqual([]);
});

describe('a state read', () => {
  const WRITE = 'update public.jobs set number = 1 where id = p_id;';
  const DECISION = "if v_status = 'fertig' then raise exception 'terminal'; end if;";
  const LOCK = 'perform 1 from public.jobs where id = p_id for update;';
  const decides = (read: string, before = ''): string => member(`${before}${read}\n${DECISION}\n${WRITE}`);
  const FORMS = [
    'select status into v_status from public.jobs where id = p_id;',
    'select status into v_status from jobs where id = p_id;',
    'select job.status into v_status from jobs job where job.id = p_id;',
    'select status from public.jobs where id = p_id into v_status;',
    'v_status := (select status from public.jobs where id = p_id);',
    'v_status = (select status from jobs where id = p_id);',
    "v_status := coalesce((select job.status from public.jobs job where job.id = p_id), 'offen');",
    "select coalesce(job.status, 'offen') into v_status from public.jobs job where job.id = p_id;",
    'if p_id is not null then v_status := (select status from public.jobs where id = p_id); end if;',
  ];

  test('is found with or without the schema, assigned, and inside coalesce', () => {
    for (const read of FORMS) {
      expect(check('state-read', [decides(read)]), read).toHaveLength(1);
      expect(check('state-read', [decides(read, `${LOCK}\n`)]), read).toEqual([]);
      // As on main, only a lock that names its schema counts.
      expect(check('state-read', [decides(read, `${LOCK.replace('public.', '')}\n`)]), read).toHaveLength(1);
    }
    const declared = decides('').replace(
      'begin',
      'declare v_status text := (select status from public.jobs where id = p_id); begin',
    );
    expect(check('state-read', [declared])).toHaveLength(1);
    for (const condition of [
      "(select status from jobs where id = p_id) = 'fertig'",
      "exists (select 1 from jobs where id = p_id and status = 'fertig')",
      "exists (select from public.jobs where id = p_id and status = 'fertig')",
      "exists (select status is distinct from 'offen' from public.jobs where id = p_id)",
      "exists (select status is distinct\n from 'offen' from public.jobs where id = p_id)",
      "exists (select case when p_id is null then 1 end from public.jobs where id = p_id and status = 'fertig')",
    ]) {
      const body = `if ${condition} then return; end if;\n${WRITE}`;
      expect(check('state-read', [member(body)]), condition).toHaveLength(1);
      expect(check('state-read', [member(`${LOCK}\n${body}`)]), condition).toEqual([]);
    }
  });

  test('is found in a condition behind a CASE expression, and decides in one', () => {
    const other = 'exists (select 1 from unnest(array[p_id]) u(id) where u.id = p_id)';
    const read = "(select status from public.jobs where id = p_id) = 'fertig'";
    for (const condition of [
      `${other} and case when p_id is null then true else ${read} end`,
      `case when p_id is null then case when now() is null then true else ${read} end end`,
      `p_id is null or case p_id when null then true else false end or ${read}`,
    ])
      for (const opening of ['if', 'if p_id is null then null; elsif'])
        expect(
          check('state-read', [member(`${opening} ${condition} then return; end if;\n${WRITE}`)]),
          condition,
        ).toHaveLength(1);
    const decision = "if case when p_id is null then true else v_status = 'fertig' end then return; end if;";
    expect(check('state-read', [member(`${FORMS[0]}\n${decision}\n${WRITE}`)])).toHaveLength(1);
  });

  test('is found in a loop whose header selects, and takes its reason there', () => {
    const REASON = `-- state-read: final-state — ${WHY}`;
    const read = 'select planned_date is null, status into v_ok, v_status from public.jobs where id = r.id;';
    const looped = (above: string, inside: string): string =>
      member(
        `${above}for r in select id from public.jobs where project_id = p_id loop\n${inside}${read}\n${DECISION}\n${WRITE}\nend loop;`,
      );
    expect(check('state-read', [looped('', '')])).toHaveLength(1);
    expect(check('state-read', [looped('', `${REASON}\n`)])).toEqual([]);
    expect(check('state-read', [looped(`${REASON}\n`, '')])).toHaveLength(2);
  });

  test('is found wherever an EXISTS names its table', () => {
    const READS_STATE = "select j.id from public.jobs j where j.status = 'fertig'";
    for (const query of [
      ...['union all', 'except', 'intersect'].map(
        (operator) => `select x from unnest(array[p_id]) x ${operator} ${READS_STATE}`,
      ),
      `select x from unnest(array[p_id]) x where x in (${READS_STATE})`,
      `select (select 1 from public.clients) from public.jobs where status = 'fertig'`,
      `select 1 from (with p as (select * from public.jobs) select * from p) q where status = 'fertig'`,
      `select 1 from (select * from public.jobs) q where status = 'fertig'`,
    ])
      expect(
        check('state-read', [member(`if exists (${query}) then return; end if;\n${WRITE}`)])[0],
        query,
      ).toContain('public.f(uuid)::jobs');
  });

  test('counts once, however many queries wrap it, and once per arm of a set operation', () => {
    const wrapped = (inner: string): string =>
      `if exists (select 1 from (select status from public.jobs where id = p_id) j${inner} where status = 'fertig') then return; end if;\n${WRITE}`;
    const REASON = `-- state-read: final-state — ${WHY}\n`;
    expect(check('state-read', [member(wrapped(''))])).toHaveLength(1);
    expect(check('state-read', [member(REASON + wrapped(''))])).toEqual([]);
    const second = ', (select status from public.jobs where id = p_id) k';
    expect(check('state-read', [member(REASON + wrapped(second))])).toHaveLength(1);
    const arm = "select 1 from public.jobs where status = 'fertig'";
    const arms = `if exists (${arm} union all ${arm}) then return; end if;\n${WRITE}`;
    expect(check('state-read', [member(REASON + arms)])).toHaveLength(1);
    expect(check('state-read', [member(REASON + REASON + arms)])).toEqual([]);
    // Its own arm answers for it, in whatever order the terms stand.
    for (const terms of ["status = 'fertig' and id = p_id", "id = p_id and status = 'fertig'"]) {
      const asked = `if exists (select 1 from public.jobs where ${terms} union all select 1 from public.clients) then return; end if;\n${WRITE}`;
      expect(check('state-read', [member(asked)]), terms).toHaveLength(1);
      expect(check('state-read', [member(`${LOCK}\n${asked}`)]), terms).toEqual([]);
    }
  });

  test('still counts after an assignment; only a select into the variable that always sets it replaces it', () => {
    const first = 'select status into v_status from public.jobs where id = p_id;';
    const other = "(select 'geparkt' from public.work_blockers where job_id = p_id limit 1)";
    const locked = 'from public.jobs where id = p_id for update nowait';
    const guarded = (read: string): string =>
      `begin ${read}; exception when lock_not_available then null; end;`;
    const into = "select 'geparkt' into v_status from public.work_blockers where job_id = p_id;";
    for (const [next, count] of [
      [into, 0],
      [`if p_id is null then ${into} end if;`, 1],
      [`begin perform 1; exception when others then ${into} end;`, 1],
      [into.replace('public.', ''), 1],
      // A query named like the start of a table is none, and the old value may survive in the new one.
      [
        `with work as (select id from public.work_blockers) ${into.replace('public.work_blockers', 'work')}`,
        1,
      ],
      [into.replace("'geparkt'", "case when p_id is null then 'geparkt' else v_status end"), 1],
      [`v_status := ${other};`, 1],
      [`v_status := coalesce(${other}, v_status);`, 1],
      [guarded(`v_status := (select status ${locked})`), 1],
      [guarded(`select status into v_status ${locked}`), 1],
      [
        "v_ok := case when p_id is not null then v_status = 'geparkt' and exists (select 1 from public.clients) else false end;",
        1,
      ],
    ] as const)
      expect(check('state-read', [decides(`${first}\n${next}`)]), next).toHaveLength(count);
    // Of two sibling handlers only one runs.
    const siblings = `begin perform 1; exception when no_data_found then ${first} when too_many_rows then ${into} end;`;
    expect(check('state-read', [decides(siblings)])).toHaveLength(1);
    // One arm may return the old value, here in a variable that is not named like a state.
    const kept = `${first}\n${into.replace(';', ' union all select v_status from public.clients;')}`;
    expect(check('state-read', [decides(kept).replaceAll('v_status', 'v_old')])).toHaveLength(1);
  });

  test("is locked only while nothing gives the lock's row variable another row", () => {
    const lockOf = (row: string): string => `perform 1 from public.jobs where id = ${row} for update;`;
    const decided = (row: string): string =>
      `select planned_date is null, status into v_unplanned, v_status from public.jobs where id = ${row};
      if v_status = 'fertig' or v_unplanned then return; end if;
      update public.jobs set updated_at = now() where id = ${row};`;
    const jobs = 'select id from public.jobs where project_id = p_id';
    for (const [row, around] of [
      ['v_id', `for v_id in ${jobs} loop @ end loop;`],
      ['v_id', 'foreach v_id in array p_ids loop @ end loop;'],
      // The loop runs its body again, so a later assignment moves the row too.
      ['v_id', 'while p_id is not null loop @ v_id := p_ids[1]; end loop;'],
      ['v_id', `${jobs} into v_id; @`],
      ['v_id', 'insert into public.jobs (number) values (1) returning number, id into v_number, v_id; @'],
      ['v_job.id', `for v_job in select * from public.jobs loop @ end loop;`],
      ['v_job.id', 'v_job.id := p_id; @'],
    ] as const)
      expect(
        check('state-read', [member(`${lockOf(row)}\n${around.replace('@', decided(row))}`)]),
        around,
      ).toHaveLength(1);
    const own = 'select parent_id into v_id from public.jobs where id = v_id for update;';
    expect(check('state-read', [member(`${own}\n${decided('v_id')}`)])).toHaveLength(1);
    for (const around of [
      'v_id := p_id; # @',
      `# for v_other in ${jobs} loop @ end loop;`,
      `# insert into v_id (id) values (p_id); perform public.f(v_id := p_id); @`,
      `for v_id in ${jobs} loop null; end loop; # @`,
    ])
      expect(
        check('state-read', [member(around.replace('#', lockOf('v_id')).replace('@', decided('v_id')))]),
        around,
      ).toEqual([]);
  });

  test('is locked by a block with a handler only inside the same part of that block', () => {
    const nowait = LOCK.replace(';', ' nowait;');
    const handler = 'exception when lock_not_available then null;';
    const rest = `${FORMS[0]}\n${DECISION}\n${WRITE}`;
    for (const body of [
      `begin ${nowait} ${handler} end;\n${rest}`,
      `begin begin ${nowait} ${handler} end;\n${rest} end;`,
      `begin ${nowait} v_x := case when p_id is null then 1 end; case when p_id is null then null; end case; ${handler}\n${rest} end;`,
      `begin perform 1; ${handler} ${nowait} end;\n${rest}`,
      `begin perform 1; exception when no_data_found then ${nowait} when others then\n${rest} end;`,
    ])
      expect(check('state-read', [member(body)]), body).toHaveLength(1);
    for (const body of [
      `begin ${nowait} end;\n${rest}`,
      `begin ${nowait}\n${rest} ${handler} end;`,
      `${nowait} begin perform 1; ${handler} end;\n${rest}`,
      `begin perform 1; exception when others then ${nowait} exit when p_id is null;\n${rest} end;`,
    ])
      expect(check('state-read', [member(body)]), body).toEqual([]);
  });

  test('is locked by the query that holds its row, not by a subquery beside it', () => {
    const siblings = (clause: string): string =>
      `exists (select 1 from public.jobs s where s.project_id = j.project_id and s.id <> j.id ${clause})`;
    const from = 'from public.jobs j where j.id = p_id';
    const use = `if v_ok and v_status = 'geparkt' then\n${WRITE}\nend if;`;
    for (const [inner, outer, count] of [
      ['for update of s', '', 1],
      ['for update', '', 1],
      ['', '', 1],
      ['', 'for update of j', 0],
      ['for update of s', 'for update', 0],
    ] as const)
      for (const read of [
        `select ${siblings(inner)} into v_ok ${from} ${outer};\n${FORMS[0]}`,
        `select j.status, ${siblings(inner)} into v_status, v_ok ${from} ${outer};`,
      ])
        expect(check('state-read', [member(`${read}\n${use}`)]), read).toHaveLength(count);
    // A joined row of the same table is another row. A lock in or around a derived table holds its rows.
    const joined = 'public.jobs j join public.jobs s on s.id = j.parent_id where j.id = p_id for update of';
    const derived = '(select status from public.jobs where id = p_id';
    for (const [source, count] of [
      [`${joined} s`, 1],
      [`${joined} j`, 0],
      [`${derived} for update) j`, 0],
      [`${derived}) j for update`, 0],
      [`${derived}) j`, 1],
      [`public.jobs j where j.id = p_id and ${siblings('for update')}`, 1],
    ] as const)
      expect(
        check('state-read', [decides(`select status into v_status from ${source};`)]),
        source,
      ).toHaveLength(count);
  });

  test("keeps its lock when another field of the lock's record changes", () => {
    const row = (text: string): string => text.replaceAll('id = p_id', 'id = v_job.id');
    for (const [set, count] of [
      ['v_job.planned_date := null;', 0],
      ['v_job.id := p_id;', 1],
      ['v_job := null;', 1],
    ] as const)
      expect(
        check('state-read', [row(member(`${LOCK}\n${set}\n${FORMS[0]}\n${DECISION}\n${WRITE}`))]),
        set,
      ).toHaveLength(count);
  });

  test('takes the alias of its own table, not that of a subquery over the same table', () => {
    for (const table of ['public.jobs', 'jobs']) {
      const sibling = `exists (select 1 from ${table} s where s.project_id = j.project_id and s.id <> j.id)`;
      for (const [columns, variables] of [
        [`j.status, ${sibling}`, 'v_status, v_sibling'],
        [`${sibling}, j.status`, 'v_sibling, v_status'],
      ]) {
        const read = `select ${columns} into ${variables} from public.jobs j where j.id = p_id;`;
        expect(check('state-read', [decides(read)]), read).toHaveLength(1);
        expect(check('state-read', [decides(read, `${LOCK}\n`)]), read).toEqual([]);
        const compared = decides(read).replace(WRITE, WRITE.replace(';', ' and status = v_status;'));
        expect(check('state-read', [compared]), read).toEqual([]);
      }
      const condition = `(select case when ${sibling} then j.status end from public.jobs j where j.id = p_id) = 'fertig'`;
      const branch = `if ${condition} then return; end if;\n${WRITE}`;
      expect(check('state-read', [member(branch)]), condition).toHaveLength(1);
    }
  });

  test('is one case for each arm of a union, with the lock and the reason of its own', () => {
    const REASON = `-- state-read: final-state — ${WHY}\n`;
    const arms = (second: string): string[] => [
      `select status into v_status from public.jobs where id = p_id union all ${second};`,
      `select status from public.jobs where id = p_id union all ${second} into v_status;`,
      `v_status := (select status from public.jobs where id = p_id union all ${second});`,
    ];
    const other = 'select status from public.jobs where id = p_other';
    for (const read of [...arms(other), ...arms(`(${other})`)]) {
      expect(check('state-read', [decides(REASON + read)]), read).toHaveLength(1);
      expect(check('state-read', [decides(REASON + REASON + read)]), read).toEqual([]);
      expect(check('state-read', [decides(read, `${LOCK}\n`)]), read).toHaveLength(1);
      const both = `${LOCK}\n${LOCK.replace('p_id', 'p_other')}\n`;
      expect(check('state-read', [decides(read, both)]), read).toEqual([]);
    }
  });

  test('of a query named like a table, or of another schema, is none', () => {
    for (const read of [
      'with jobs as (select p_id as id, p_status as status) select status into v_status from jobs where id = p_id;',
      'select status into v_status from private.jobs where id = p_id;',
      'select status into v_status from jobs(p_id);',
    ])
      expect(check('state-read', [decides(read)]), read).toEqual([]);
    // Nor does such a query lock the table.
    const fake = 'with jobs as (select 1 as id) select 1 into v_x from jobs where id = p_id for update;\n';
    expect(check('state-read', [decides(FORMS[0] ?? '', fake)])).toHaveLength(1);
  });

  test('passes by comparing the state on write only when it holds the state itself', () => {
    const compared = (read: string): string =>
      member(
        `${read}\n${DECISION}\nupdate public.jobs set number = 1 where id = p_id and status = v_status;`,
      );
    expect(check('state-read', [compared(FORMS[4] ?? '')])).toEqual([]);
    expect(check('state-read', [compared(FORMS[6] ?? '')])).toHaveLength(1);
  });

  test('passes by comparing on write only while the state and the row id keep the values of the read', () => {
    const sibling = 'exists (select 1 from public.jobs s where s.project_id = j.project_id and s.id <> j.id)';
    const read = `select status, ${sibling} into v_status, v_ok from public.jobs j where j.id = v_id;`;
    const write = 'update public.jobs set planned_date = null where id = v_id and status = v_status;';
    const use = (set: string): string => `if v_ok and v_status = 'geparkt' then ${set} end if;`;
    const own = read.replace('select ', 'select parent_id, ').replace('into ', 'into v_id, ');
    for (const [body, count] of [
      [`${read} ${use('null;')} ${write}`, 0],
      [`${read} ${use("v_status := 'nicht_bearbeitet';")} ${write}`, 1],
      [`${read} ${use('v_id := p_id;')} ${write}`, 1],
      [`${own} ${use('null;')} ${write}`, 1],
      // A loop runs the write again; what follows the write or its loop comes too late to matter.
      [`${read} ${use('null;')} while v_ok loop ${write} v_id := p_id; end loop;`, 1],
      [`${read} ${use('null;')} while v_ok loop ${write} end loop; v_id := p_id;`, 0],
      [`${read} ${use('null;')} ${write} while v_ok loop v_id := p_id; end loop;`, 0],
    ] as const)
      expect(check('state-read', [member(body)]), body).toHaveLength(count);
    const record =
      "select * into v_job from public.jobs where id = p_id; if v_job.status = 'x' then # end if;";
    const compared = write.replace('v_id', 'p_id').replace('v_status', 'v_job.status');
    for (const [set, count] of [
      ['v_job.planned_date := null;', 0],
      ["v_job.status := 'y';", 1],
      ['v_job := null;', 1],
    ] as const)
      expect(check('state-read', [member(`${record.replace('#', set)} ${compared}`)]), set).toHaveLength(
        count,
      );
  });

  test('states its reason above the read, one per read', () => {
    const REASON = `-- state-read: final-state — ${WHY}`;
    for (const read of FORMS.slice(0, 8))
      expect(check('state-read', [decides(`${REASON}\n${read}`)]), read).toEqual([]);
    const twice = `${DECISION}\n${FORMS[0]}`;
    expect(check('state-read', [decides(`${REASON}\n${FORMS[0]}\n${twice}`)])).toHaveLength(1);
    expect(
      check('state-read', [decides(`${REASON}\n${FORMS[0]}\n${DECISION}\n${REASON}\n${FORMS[0]}`)]),
    ).toEqual([]);
  });
});
