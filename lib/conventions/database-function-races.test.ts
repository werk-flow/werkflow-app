// Rule test: state-dependent database writes lock before deciding or compare the state on write.
import { describe, expect, test } from 'bun:test';
import { publicationBase } from '../testing/publication/shrink-only-lists';
import {
  committedMigrations,
  type DatabaseFunction,
  latestDatabaseFunctions,
  type Migration,
} from './database-functions';
import {
  unclaimedAttempts,
  unguardedVersionBumps,
  unlockedClockEvents,
  unlockedJobProjectCopies,
} from './database-function-races';
import { unlockedStateDecisions } from './database-state-reads';
import { repositoryRoot } from './product-sources';
import { keysOf, migrationsAt, type SqlCase, sqlReasonFindings } from './sql-reasons';
import unclaimedRetryKeys from './unclaimed-retry-keys.json';
import unlockedStateReads from './unlocked-state-reads.json';

// Tier 2 for row-lock and replay rules in docs/technical/code-quality.md, "Write related rows". Version bumps
// lock first or compare the expected version, and take an expected-version or retry key (JSON versions
// count). A trigger already acts on its statement's row and needs no key. Clock writes first lock the
// employee record for update. Job-project copies hold for share or stronger against project moves. Retry
// claims follow a raising actor guard, precede every return and run on every path as a standalone perform,
// assignment or the whole replay condition. They bind the operation, actor and request to the key.
// State decisions hold a share-or-stronger row lock or compare that same state on write.
// An exception states its reason in the migration (sql-reasons.ts): `-- state-read: <reason> — <why>` directly
// above the statement, `version-bump` likewise, and `retry-key` above the `create function`. The lists here and
// in unlocked-state-reads.json hold the cases judged before that, each for the one migration it names.
// unclaimed-retry-keys.json is debt and only shrinks.
// Reviewed-set action rules: reviewed-set-actions.test.ts.

/** Reviewed version bumps older than the comments, by `signature::table`, with the migration they were judged on. */
const VERSION_BUMP_EXEMPTIONS: Readonly<Record<string, string>> = {
  'public.decide_time_account_adjustment(uuid, uuid, bigint, time_period_finding_decision, text, uuid, uuid)::time_accounts':
    '20261026120000: a relative balance change (`current_balance_minutes + minutes`) that decides nothing on the account; the update’s own row lock orders it after any writer that holds the account',
  'public.create_time_account_policy_version(uuid, uuid, text, boolean, date, time_absence_treatment, time_absence_treatment, time, time, jsonb, jsonb, jsonb, uuid, uuid, text)::time_account_policies':
    '20260901121000: the only writer of time_account_policies; every call serializes on the organization’s time_policy advisory lock before it reads, and p_operation_id answers a retry',
  'public.set_invoice_release_required(uuid, uuid, boolean)::invoices':
    '20270902090000: an Admin’s switch, idempotent by its target value: it returns each waiting invoice it reads `for update`, and a repeat finds none waiting',
  'app_private.sync_legacy_job_planning_occurrence()::planning_occurrences':
    '20271222120023: a trigger that mirrors the job row its statement changed onto the projected occurrence; it reads the occurrence it moves `for update` and decides nothing on it, and the cancel’s own `status <> cancelled` filter is rechecked under the update’s row lock',
  'public.save_inventory_stock_count_line(uuid, uuid, uuid, uuid, numeric, boolean, text)::inventory_stock_counts':
    '20270810100000: the revision counts entries and decides nothing here; app_private.lock_open_inventory_stock_count locks the count `for update` first, and the booking is the step that names the expected revision',
  'public.review_inventory_stock_count(uuid, uuid, uuid)::inventory_stock_counts':
    '20270810100000: a review starts a new revision whatever came before; app_private.lock_open_inventory_stock_count locks the count `for update` first, and the booking is the step that names the expected revision',
};

/** Reviewed retry keys older than the comments, by signature, with the migration they were judged on. Shrink only. */
const RETRY_KEY_EXEMPTIONS: Readonly<Record<string, string>> = {
  'public.get_invoice_created_by_attempt(uuid, uuid, uuid)':
    '20271003100000: a read: it names the invoice an earlier attempt created and writes nothing',
  'public.book_goods_receipt(uuid, uuid, uuid, uuid, jsonb, jsonb, timestamp with time zone, text, text, text, uuid)':
    '20271204110012: a SECURITY DEFINER write, which security_boundaries.sql forbids to reach claim_write_attempt (service_role executes it); under an advisory lock on its key it compares the full request and refuses a changed one (goods_receipt_idempotency_conflict)',
};

const planted = (sql: string): DatabaseFunction[] => latestDatabaseFunctions([{ file: 'planted.sql', sql }]);
const committed = latestDatabaseFunctions(committedMigrations());
const published = migrationsAt(publicationBase(repositoryRoot));

describe('database functions lock what they decide on', () => {
  test('a version bump locks its row and names the expected version or a retry key', () => {
    expect(
      sqlReasonFindings('version-bump', committed, unguardedVersionBumps(committed), {
        reviewed: VERSION_BUMP_EXEMPTIONS,
        published,
      }),
      'Read the row `for update` before the bump and take p_expected_version or a retry key (docs/technical/code-quality.md, "Write related rows")',
    ).toEqual([]);
  });

  test('a clock event is written with the employee record locked', () => {
    expect(unlockedClockEvents(committed)).toEqual([]);
  });

  test("a job's project is copied with the job locked", () => {
    expect(unlockedJobProjectCopies(committed)).toEqual([]);
  });

  test('a state-dependent write reads the state under a row lock or compares it on write', () => {
    expect(
      sqlReasonFindings('state-read', committed, unlockedStateDecisions(committed), {
        reviewed: unlockedStateReads,
        published,
      }),
      'Read the state `for update` or `for share` before deciding, or compare the read state in the write WHERE (docs/technical/code-quality.md, "Write related rows")',
    ).toEqual([]);
  });

  test('a retry key is claimed after the actor check', () => {
    expect(
      sqlReasonFindings('retry-key', committed, unclaimedAttempts(committed), {
        reviewed: RETRY_KEY_EXEMPTIONS,
        published,
        debt: Object.fromEntries(unclaimedRetryKeys.map((signature) => [signature, 1])),
      }),
      'After the actor check, call app_private.claim_write_attempt(p_organization_id, p_actor_id, <the key>, \'<the function name>\', <the request as jsonb>), or claim_write_attempt_step from a security definer function (docs/technical/code-quality.md, "Write related rows")',
    ).toEqual([]);
  });
});

// Each probe against the flagged code of a review finding and its landed fix.
describe('the probes catch the flagged code', () => {
  const withoutPlanLock = (migrations: readonly Migration[]): Migration[] =>
    migrations.filter((migration) => !migration.file.includes('_lock_the_onboarding_plan_while_'));

  test('an onboarding plan bumped without its lock fails, and the plan lock passes', () => {
    const before = unguardedVersionBumps(latestDatabaseFunctions(withoutPlanLock(committedMigrations())));
    const planBumps = (cases: readonly SqlCase[]): string[] =>
      cases
        .filter(
          ({ fn, key }) =>
            fn.name === 'public.acknowledge_personnel_item_review_base' &&
            key.endsWith('::personnel_onboarding_plans'),
        )
        .map(({ problem }) => problem);
    expect(planBumps(before)).toEqual(['locks no personnel_onboarding_plans row first']);
    expect(planBumps(unguardedVersionBumps(committed))).toEqual([]);
  });

  test('a bump without a key fails; a trigger, an expected-version filter and JSON versions pass', () => {
    const sql = [
      'create function public.unkeyed(p_id uuid) returns void language plpgsql as $$ begin',
      '  perform 1 from public.plans where id = p_id for update;',
      '  update public.plans set version = version + 1 where id = p_id; end $$;',
      'create function public.unlocked(p_id uuid, p_expected_version bigint) returns void language plpgsql as $$ begin',
      '  update public.plans plan set version = plan.version + 1 where plan.id = p_id; end $$;',
      'create function public.compared(p_id uuid, p_expected_version bigint) returns void language plpgsql as $$ begin',
      '  update public.plans set version = version + 1 where id = p_id and version = p_expected_version; end $$;',
      'create function app_private.bump() returns trigger language plpgsql as $$ begin',
      '  perform 1 from public.plans where id = new.plan_id for update;',
      '  update public.plans set version = version + 1 where id = new.plan_id; return new; end $$;',
      'create function public.batch(p_items jsonb) returns void language plpgsql as $$ begin',
      "  perform 1 from public.plans where id = (p_items->>'id')::uuid and version = (p_items->>'version')::int for update;",
      "  update public.plans set version = version + 1 where id = (p_items->>'id')::uuid; end $$;",
      'create function public.other_locked(p_id uuid, p_expected_version bigint) returns void language plpgsql as $$ begin',
      '  perform 1 from public.plans plan join public.requirements r on r.plan_id = plan.id where plan.id = p_id for update of r;',
      '  update public.plans set version = version + 1 where id = p_id; end $$;',
      'create function public.alias_locked(p_id uuid, p_expected_version bigint) returns void language plpgsql as $$ begin',
      '  perform 1 from public.plans plan join public.requirements r on r.plan_id = plan.id where plan.id = p_id for update of plan;',
      '  update public.plans set version = version + 1 where id = p_id; end $$;',
      // A bump asks only for a lock on the table, so the bare name, which proves no more, stays out.
      'create function public.bare_locked(p_id uuid, p_source_id uuid, p_expected_version bigint) returns void language plpgsql as $$ begin',
      '  perform 1 from plans where id = p_source_id for update;',
      '  update public.plans set version = version + 1 where id = p_id; end $$;',
    ].join('\n');
    expect(keysOf(unguardedVersionBumps(planted(sql)))).toEqual([
      'public.unkeyed(uuid)::plans',
      'public.unlocked(uuid, bigint)::plans',
      'public.other_locked(uuid, bigint)::plans',
      'public.bare_locked(uuid, uuid, bigint)::plans',
    ]);
  });

  test('SQL text inside a string or a dollar quote locks nothing', () => {
    const sql = (lock: string): string => `create function public.quoted(p_id uuid, p_expected_version bigint)
      returns void language plpgsql as $$ begin ${lock};
      update public.plans set version = version + 1 where id = p_id; end $$;`;
    expect(
      keysOf(unguardedVersionBumps(planted(sql("raise notice 'select 1 from public.plans for update'")))),
    ).toEqual(['public.quoted(uuid, bigint)::plans']);
    expect(
      keysOf(
        unguardedVersionBumps(planted(sql("raise notice 'it''s; select 1 from public.plans for update'"))),
      ),
    ).toEqual(['public.quoted(uuid, bigint)::plans']);
    expect(
      keysOf(unguardedVersionBumps(planted(sql('execute $q$select 1 from public.plans for update$q$')))),
    ).toEqual(['public.quoted(uuid, bigint)::plans']);
    expect(
      keysOf(unguardedVersionBumps(planted(sql('perform 1 from public.plans where id = p_id for update')))),
    ).toEqual([]);
  });

  test('finding 142: a break end written without the clock lock fails, and the lock passes', () => {
    const flagged = [
      'create function public.update_time_tracking_settings(p_organization_id uuid, p_break_ends jsonb)',
      'returns void language plpgsql as $$ begin',
      '  insert into public.time_entries (user_id, organization_id, entry_type, timestamp, is_manual, status, job_id)',
      "  select (break_end ->> 'user_id')::uuid, p_organization_id, 'break_end', now(), false, 'approved',",
      "    (break_end ->> 'job_id')::uuid",
      '  from jsonb_array_elements(p_break_ends) break_end;',
      'end $$;',
    ];
    const lock = [
      '  perform 1 from public.employee_records employee',
      '  where employee.organization_id = p_organization_id',
      "    and employee.user_id in (select (break_end ->> 'user_id')::uuid from jsonb_array_elements(p_break_ends) break_end)",
      '  order by employee.id',
      '  for update;',
    ];
    expect(unlockedClockEvents(planted(flagged.join('\n')))).toHaveLength(1);
    expect(
      unlockedClockEvents(planted([...flagged.slice(0, 2), ...lock, ...flagged.slice(2)].join('\n'))),
    ).toEqual([]);
  });

  test('app#539: an invoice-line guard must lock the parent before its state predicate', () => {
    const sql = (
      before: string,
      lock = '',
    ): string => `create function app_private.guard_issued_invoice_lines()
      returns trigger language plpgsql as $$ begin ${before}
      if exists (select 1 from public.invoices invoice
        where invoice.status <> 'entwurf' and invoice.id = old.invoice_id ${lock})
      then raise exception 'invoice_issued'; end if;
      return case when tg_op = 'DELETE' then old else new end; end $$;`;
    const lock = 'perform 1 from public.invoices invoice where invoice.id = old.invoice_id for share;';
    const rejected = [
      ...[
        '',
        lock.replace('old.invoice_id', 'new.invoice_id'),
        lock.replace('for share', 'limit 1 for share'),
        lock.replace('for share', 'for share skip locked'),
        // S6: an empty second source leaves the cross product, and the lock, empty.
        lock.replace('invoice where', 'invoice, public.invoice_lines line where'),
        lock.replace('where invoice.id', "where invoice.status <> 'entwurf' and invoice.id"),
        `if false then ${lock} end if;`,
      ].map((before) => sql(before)),
      sql('', 'for share'),
      sql('').replace('if exists', 'if false then null; elsif exists'),
      sql(lock).replace('and invoice.id = old.invoice_id', 'or invoice.id = new.invoice_id'),
    ];
    for (const source of rejected) {
      expect(keysOf(unlockedStateDecisions(planted(source))), source).toEqual([
        'app_private.guard_issued_invoice_lines()::invoices',
      ]);
    }
    expect(keysOf(unlockedStateDecisions(planted(sql(lock)))).length).toBe(0);
  });

  test('state reads lock before the decision, or the write compares the state that was read', () => {
    const read = 'select job.status into v_status from public.jobs job where job.id = p_id';
    const lock = 'perform 1 from public.jobs job where job.id = p_id for update;';
    const compared = 'update public.jobs set status = p_status where id = p_id and status = v_status;';
    type Slots = Partial<Record<'read' | 'before' | 'after' | 'write', string>>;
    const sql = ({
      read: source = `${read};`,
      before = '',
      after = '',
      write = 'update public.jobs set status = p_status where id = p_id;',
    }: Slots = {}): string =>
      `create function public.state_write(p_id uuid, p_status text) returns void language plpgsql as $$
      declare v_status text; v_job record; v_id uuid; begin
      ${before} ${source}
      if v_status = 'fertig' then raise exception 'terminal'; end if;
      ${after} ${write}
      end $$;`;
    const rejected = [
      sql(),
      sql({ read: `${read} for key share;` }),
      // S8: a skipped row leaves v_status null, and the later write waits for it and writes.
      sql({ read: `${read} for update skip locked;` }),
      // S9: the comparison guards another row than the one the decision read.
      sql({ write: compared.replace('id = p_id', 'id = v_id') }),
      sql({
        read: 'select job.status into v_status from public.jobs job join public.projects project on project.id = job.project_id where job.id = p_id for update of project;',
      }),
      sql({ after: lock }),
      sql({ before: `if p_status is null then ${lock} end if;` }),
      sql({ before: lock.replace('job where', 'job, public.projects project where') }),
      sql({ before: `raise notice '${lock}';` }),
      sql({ before: `execute $q$${lock}$q$;` }),
      sql({ before: `-- ${lock}\n` }),
      ...['not (status = v_status)', 'status = v_status is false', 'state = v_status'].map((term) =>
        sql({ write: compared.replace('status = v_status', term) }),
      ),
      sql({ write: compared.replace('and status', 'or status') }),
      sql({ write: `${compared} insert into public.events (id) values (p_id);` }),
      sql({
        write:
          'update public.jobs job set status = p_status from public.projects project where job.id = p_id and project.status = v_status;',
      }),
      sql({
        write:
          'update public.jobs job set status = coalesce((select p_status where job.status = v_status and p_id is not null), p_status) where job.id = p_id;',
      }),
      sql({ after: `${read};`, write: compared }),
      sql({ after: `if p_status is null then ${read}; end if;`, write: compared }),
      sql().replace("if v_status = 'fertig'", "if p_id is null then null; elsif v_status = 'fertig'"),
      sql({
        read: 'select job.id, job.status into v_id, v_status from public.jobs job; select id into v_id from public.projects;',
      }),
      sql({ read: `${read}; if p_status is null then ${read} for update; end if;` }),
      sql().replace(
        "if v_status = 'fertig' then raise exception 'terminal'; end if;",
        "case v_status when 'fertig' then raise exception 'terminal'; end case;",
      ),
      sql({
        read: 'select job.id, job.status into v_id, v_status from public.jobs job where job.id = p_id;',
      }),
      sql({ read: 'select job.* into strict v_job from public.jobs job where job.id = p_id;' }).replaceAll(
        'if v_status',
        'if v_job.status',
      ),
      sql().replaceAll('job.status', 'job.execution_state'),
    ];
    const accepted = [
      ...['for share', 'for update', 'for no key update', 'for update of job'].map((clause) =>
        sql({ read: `${read} ${clause};` }),
      ),
      sql({ before: lock }),
      sql({ write: compared }),
      sql({ write: 'update public.jobs set status = p_status where status = v_status and id = p_id;' }),
      sql({
        write: 'update public.jobs job set status = p_status where job.status = v_status and job.id = p_id;',
      }),
      sql({
        write:
          'update public.jobs job set status = coalesce((select p_status where p_id is not null), p_status) where job.status = v_status and job.id = p_id;',
      }),
      sql({ write: 'return;' }),
      sql().replace("if v_status = 'fertig'", 'if p_id is null'),
      sql({ read: `${read}; ${read} for update;` }),
      sql({ read: 'select * into v_job from public.jobs where id = p_id for share;' }).replaceAll(
        'if v_status',
        'if v_job.status',
      ),
    ];
    for (const source of rejected)
      expect(keysOf(unlockedStateDecisions(planted(source))).length, source).toBe(1);
    for (const source of accepted)
      expect(keysOf(unlockedStateDecisions(planted(source))).length, source).toBe(0);
  });

  test('app#673: a repeat that compares only the customer fails; a claim after the actor check passes', () => {
    // The replay of record_client_price_condition the review flagged (migration 20270601100000).
    const guard = '  perform app_private.lock_office_actor(p_organization_id, p_actor_id);';
    type Slots = { beforeCheck?: string; check?: string; afterCheck?: string; afterReplay?: string };
    const sql = ({ beforeCheck = '', check = guard, afterCheck = '', afterReplay = '' }: Slots): string =>
      `create function public.record_client_price_condition(p_actor_id uuid, p_organization_id uuid,
        p_client_id uuid, p_attempt_key uuid, p_material_discount_tenths integer)
      returns jsonb language plpgsql as $$ declare v_earlier public.client_price_conditions; begin
      ${beforeCheck} ${check} ${afterCheck}
      select * into v_earlier from public.client_price_conditions condition
      where condition.organization_id = p_organization_id and condition.attempt_key = p_attempt_key;
      if found then
        if v_earlier.client_id <> p_client_id then raise exception 'invalid_input'; end if;
        return jsonb_build_object('conditionId', v_earlier.id);
      end if;
      ${afterReplay} return null; end $$;`;
    const claim = (operation = 'record_client_price_condition'): string =>
      `  perform app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, '${operation}',
    jsonb_build_object('clientId', p_client_id, 'material', p_material_discount_tenths));`;
    const problem = (slots: Slots): string | undefined =>
      unclaimedAttempts(planted(sql(slots))).map((found) => found.problem)[0];

    expect(problem({})).toBe('takes p_attempt_key and claims no attempt');
    expect(problem({ afterCheck: claim() })).toBeUndefined();
    const unguarded = 'claims its attempt before it checks p_actor_id';
    expect(problem({ beforeCheck: claim() })).toBe(unguarded);
    // A member read or a predicate whose answer decides nothing is no actor check.
    for (const check of [
      '  perform 1 from public.organization_members member where member.user_id = p_actor_id;',
      '  perform app_private.p1_24_has_effective_access(p_organization_id, p_actor_id);',
      '  if app_private.is_org_admin(p_organization_id, p_actor_id) then null; end if;',
      '  perform app_private.get_user_admin_or_manager_org_ids(p_actor_id);',
      '  if p_material_discount_tenths = 0 then perform app_private.lock_office_actor(p_organization_id, p_actor_id); end if;',
    ]) {
      expect(problem({ check, afterCheck: claim() }), check).toBe(unguarded);
    }
    expect(
      problem({
        check:
          "  if not app_private.is_org_admin(p_organization_id, p_actor_id) then raise exception 'not_authorized'",
        afterCheck: `; end if;\n${claim()}`,
      }),
    ).toBeUndefined();
    // Another term in the condition lets a non-Admin through when it is false.
    expect(
      problem({
        check:
          "  if not app_private.is_org_admin(p_organization_id, p_actor_id) and p_material_discount_tenths = 0 then raise exception 'not_authorized'",
        afterCheck: `; end if;\n${claim()}`,
      }),
    ).toBe(unguarded);
    // The claim itself can decide whether to return the first answer. A second term can skip it.
    const replay = claim().replace('perform ', 'if not ').replace(/;$/, ' then return null; end if;');
    expect(problem({ afterCheck: replay })).toBeUndefined();
    const branch = 'case when p_material_discount_tenths = 0 then null; else perform 1;';
    expect(problem({ afterCheck: `${branch} end case; ${claim()}` })).toBeUndefined();
    for (const afterCheck of [
      replay.replace(' then', ' and p_material_discount_tenths = 0 then'),
      replay.replace('if not', 'if p_material_discount_tenths = 0 or not'),
      `if found then perform 1; ${replay} end if;`,
      `begin perform 1; exception when others then null; ${replay} end;`,
      `if p_material_discount_tenths = 0 then ${claim()} end if;`,
      `${branch} ${claim()} end case;`,
      claim()
        .replace('perform ', 'v_earlier := case when p_material_discount_tenths = 0 then ')
        .replace(/;$/, ' else null end;'),
    ]) {
      expect(problem({ afterCheck }), afterCheck).toBe('claims its attempt on one branch only');
    }
    // A repeat answered before the claim compares nothing.
    expect(problem({ afterReplay: claim() })).toBe('returns before it claims its attempt');
    expect(problem({ afterCheck: claim('save_offer_content') })).toBe(
      "claims p_attempt_key as 'save_offer_content', not p_attempt_key as 'record_client_price_condition'",
    );
    expect(problem({ afterCheck: `  raise notice '${claim().replaceAll("'", "''")}';` })).toBe(
      'takes p_attempt_key and claims no attempt',
    );

    // A definer function claims through the step, behind the request or the inventory manager lock, which raise. Every demand stays.
    const step = claim().replace('claim_write_attempt', 'claim_write_attempt_step');
    const check = '  perform app_private.lock_request_manager(p_organization_id, p_actor_id);';
    expect(problem({ check, afterCheck: step })).toBeUndefined();
    const inventoryCheck = check.replace('lock_request_manager', 'lock_inventory_manager');
    expect(problem({ check: inventoryCheck, afterCheck: step })).toBeUndefined();
    expect(problem({ check: inventoryCheck, beforeCheck: step })).toBe(unguarded);
    expect(problem({ check })).toBe('takes p_attempt_key and claims no attempt');
    expect(problem({ check, beforeCheck: step })).toBe(unguarded);
    expect(problem({ check, afterReplay: step })).toBe('returns before it claims its attempt');
    expect(problem({ check: check.replace('p_actor_id', 'p_client_id'), afterCheck: step })).toBe(unguarded);
    expect(problem({ check: '', afterCheck: step })).toBe(unguarded);
    // Another manager lock, or another step whose name only starts alike, proves nothing.
    expect(
      problem({
        check: '  perform app_private.lock_project_manager(p_organization_id, p_actor_id);',
        afterCheck: step,
      }),
    ).toBe(unguarded);
    expect(problem({ afterCheck: step.replace('attempt_step', 'attempt_steps') })).toBe(
      'takes p_attempt_key and claims no attempt',
    );
  });

  test('a retry key in an app_private step, or a key under another name, needs no claim', () => {
    const sql = [
      'create function app_private.invoice_attempt(p_organization_id uuid, p_attempt_key uuid) returns uuid',
      'language sql as $$ select null::uuid $$;',
      'create function public.create(p_organization_id uuid, p_request_id uuid) returns void',
      'language sql as $$ select 1 $$;',
      'create function public.reserve(p_organization_id uuid, p_idempotency_key uuid) returns void',
      'language sql as $$ select 1 $$;',
    ].join('\n');
    expect(keysOf(unclaimedAttempts(planted(sql)))).toEqual(['public.reserve(uuid, uuid)']);
  });

  test("finding 182: a job's project copied without a lock fails, and `for share` passes", () => {
    const sql = (
      lock: string,
    ): string => `create function public.plan_job_material(p_organization_id uuid, p_job_id uuid)
      returns uuid language plpgsql as $$ declare v_project_id uuid; begin
      select job.project_id into v_project_id from public.jobs job
      where job.id = p_job_id and job.organization_id = p_organization_id${lock};
      insert into public.job_material_lines (job_id, project_id) values (p_job_id, v_project_id);
      return null; end $$;`;
    expect(unlockedJobProjectCopies(planted(sql('')))).toHaveLength(1);
    expect(unlockedJobProjectCopies(planted(sql('\n    for key share')))).toHaveLength(1);
    expect(unlockedJobProjectCopies(planted(sql('\n    for share')))).toEqual([]);
  });
});

describe('latest definitions', () => {
  test('a later create replaces, a rename moves, a drop removes, quoted text defines nothing', () => {
    const functions = planted(
      [
        `create policy "the job's team" on public.jobs for select using (true); -- it's a comment`,
        'create function public.f(p_a uuid) returns void language sql as $$ select 1 $$;',
        'create or replace function public.f(p_a uuid) returns void language sql as $body$ select 2 $body$;',
        'create function public.g(p_a uuid, p_b timestamptz default now()) returns void language sql as $$ select 3 $$;',
        'alter function public.g(uuid, timestamp with time zone) rename to g_base;',
        'alter function public.g_base(uuid, timestamptz) set schema app_private;',
        'create function "public"."h"(integer) returns trigger language plpgsql as $$ begin return new; end $$;',
        'drop function if exists public.h(int);',
        "comment on function public.f(uuid) is 'Not a statement: drop function public.f(uuid);';",
      ].join('\n'),
    );
    expect(functions.map(({ signature, body, isTrigger }) => [signature, body.trim(), isTrigger])).toEqual([
      ['public.f(uuid)', 'select 2', false],
      ['app_private.g_base(uuid, timestamp with time zone)', 'select 3', false],
    ]);
  });

  test('a parenthesis or comma inside a quoted default ends no parameter', () => {
    const functions = planted(
      [
        "create function public.f(p_note text default ')', p_sep text default ',', p_expected_version bigint default 0)",
        'returns void language sql as $$ select 1 $$;',
      ].join('\n'),
    );
    expect(functions.map(({ signature, parameters }) => [signature, parameters])).toEqual([
      ['public.f(text, text, bigint)', ['p_note', 'p_sep', 'p_expected_version']],
    ]);
  });
});
