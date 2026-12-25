// Rule test: state-dependent database writes lock before deciding or compare the state on write.
import { describe, expect, test } from 'bun:test';
import unlockedStateReads from './unlocked-state-reads.json';
import {
  committedMigrations,
  type DatabaseFunction,
  latestDatabaseFunctions,
  type Migration,
  openBlocks,
  outerLevel,
  outsideQuotes,
  splitTopLevel,
} from './database-functions';
import unclaimedRetryKeys from './unclaimed-retry-keys.json';

// Tier 2 for row-lock and replay rules in docs/technical/code-quality.md, "Write related rows". Version bumps
// lock first or compare the expected version, and take an expected-version or retry key (JSON versions
// count). A trigger already acts on its statement's row and needs no key. Clock writes first lock the
// employee record for update. Job-project copies hold for share or stronger against project moves. Retry
// claims follow a raising actor guard, precede every return and run on every path as a standalone perform or
// assignment. They bind the operation, actor and request to the key. State decisions hold a share-or-stronger
// row lock or compare that same state on write. unlocked-state-reads.json lists the reviewed reads, each with the
// reason it needs no lock; it only shrinks. Reviewed-set action rules: reviewed-set-actions.test.ts.

/** Reviewed version bumps, keyed `function::table`, with the reason the rule does not fit. Shrink only. */
const VERSION_BUMP_EXEMPTIONS: Readonly<Record<string, string>> = {
  'public.decide_time_account_adjustment::time_accounts':
    'a relative balance change (`current_balance_minutes + minutes`) that decides nothing on the account; the update’s own row lock orders it after any writer that holds the account',
  'public.create_time_account_policy_version::time_account_policies':
    'the only writer of time_account_policies; every call serializes on the organization’s time_policy advisory lock before it reads, and p_operation_id answers a retry',
  'public.set_invoice_release_required::invoices':
    'an Admin’s switch, idempotent by its target value: it returns each waiting invoice it reads `for update`, and a repeat finds none waiting',
  'app_private.sync_legacy_job_planning_occurrence::planning_occurrences':
    'a trigger that mirrors the job row its statement changed onto the projected occurrence; it reads the occurrence it moves `for update` and decides nothing on it, and the cancel’s own `status <> cancelled` filter is rechecked under the update’s row lock',
  'public.save_inventory_stock_count_line::inventory_stock_counts':
    'the revision counts entries and decides nothing here; app_private.lock_open_inventory_stock_count locks the count `for update` first, and the booking is the step that names the expected revision',
  'public.review_inventory_stock_count::inventory_stock_counts':
    'a review starts a new revision whatever came before; app_private.lock_open_inventory_stock_count locks the count `for update` first, and the booking is the step that names the expected revision',
};

const KEY_PARAMETER =
  /^p_(?:expected_[a-z_0-9]+|[a-z_0-9]*(?:version|revision)[a-z_0-9]*|operation_id|[a-z_0-9]*attempt_key)$/;
const JSON_VERSION = /->>\s*'(?:expected_?)?version'/;
// A row lock and its optional `of` list; a lock without one holds every table the statement reads.
const ROW_LOCK = /\bfor\s+(?:no\s+key\s+)?update\b(?:\s+of\s+([a-z_0-9]+(?:\s*,\s*[a-z_0-9]+)*))?/;
const SHARE_OR_STRONGER =
  /\bfor\s+(?:share|no\s+key\s+update|update)\b(?:\s+of\s+([a-z_0-9]+(?:\s*,\s*[a-z_0-9]+)*))?/;
const NOT_AN_ALIAS =
  /^(?:where|join|inner|left|right|cross|on|using|for|order|group|limit|set|returning|natural)$/;
const UPDATE =
  /\bupdate\s+(?:only\s+)?(?:public\.)?([a-z_][a-z_0-9]*)(?:\s+(?:as\s+)?(?!set\b)[a-z_][a-z_0-9]*)?\s+set\b/g;
const VERSION_BUMP = /\b(?:[a-z_]+_)?(?:version|revision)\s*=\s*[^,;]*?\+\s*1\b/;
const EXPECTED_VERSION_FILTER = /\bwhere\b[^;]*\b(?:[a-z_]+_)?(?:version|revision)\s*=\s*p_[a-z_0-9]+/;

/** Whether the statement locks rows of `public.<table>` with the given clause. */
function locksTable(statement: string, table: string, clause: RegExp = ROW_LOCK): boolean {
  const lock = clause.exec(statement);
  const reads = [
    ...statement.matchAll(
      new RegExp(String.raw`\bpublic\.${table}\b(?:\s+(?:as\s+)?([a-z_][a-z_0-9]*))?`, 'g'),
    ),
  ];
  if (!lock || reads.length === 0) return false;
  const targets = lock[1]?.split(',').map((name) => name.trim());
  if (!targets) return true;
  const names = reads.map((read) => (read[1] && !NOT_AN_ALIAS.test(read[1]) ? read[1] : table));
  return names.some((name) => targets.includes(name));
}

/** Whether an earlier statement of the body locks rows of `public.<table>`; SQL text inside quotes locks nothing. */
function lockedBefore(body: string, index: number, table: string): boolean {
  return outsideQuotes(body)
    .slice(0, index)
    .split(';')
    .some((statement) => locksTable(statement, table));
}

function statementAt(body: string, index: number): string {
  const end = body.indexOf(';', index);
  return body.slice(index, end < 0 ? undefined : end);
}

/** `function::table` for every version bump without a lock or without a key. */
function unguardedVersionBumps(functions: readonly DatabaseFunction[]): Map<string, string> {
  const problems = new Map<string, string>();
  for (const fn of functions) {
    const keyed =
      fn.isTrigger || fn.parameters.some((name) => KEY_PARAMETER.test(name)) || JSON_VERSION.test(fn.body);
    for (const match of fn.body.matchAll(UPDATE)) {
      const table = match[1] ?? '';
      const statement = statementAt(fn.body, match.index);
      const assignments = statement.split(/\bwhere\b/)[0] ?? '';
      if (!VERSION_BUMP.test(assignments)) continue;
      const locked = EXPECTED_VERSION_FILTER.test(statement) || lockedBefore(fn.body, match.index, table);
      if (locked && keyed) continue;
      const missing = [
        locked ? null : `locks no ${table} row first`,
        keyed ? null : 'takes no expected version or retry key',
      ];
      problems.set(`${fn.name}::${table}`, `${fn.file}: ${missing.filter(Boolean).join(' and ')}`);
    }
  }
  return problems;
}

/** Clock events written without the person's employee record locked first. */
function unlockedClockEvents(functions: readonly DatabaseFunction[]): string[] {
  return functions.flatMap((fn) =>
    [...fn.body.matchAll(/\binsert\s+into\s+public\.time_entries\b/g)]
      .filter((match) => !lockedBefore(fn.body, match.index, 'employee_records'))
      .map(() => `${fn.file}: ${fn.name} writes a clock event without locking the employee record`),
  );
}

/** A job's project read into a variable without a lock that a project move waits for. */
function unlockedJobProjectCopies(functions: readonly DatabaseFunction[]): string[] {
  const copy = /\bselect\b[^;]*\bproject_id\b[^;]*\binto\b[^;]*\bfrom\s+public\.jobs\b[^;]*/g;
  return functions.flatMap((fn) =>
    [...outsideQuotes(fn.body).matchAll(copy)]
      .filter((match) => !locksTable(match[0], 'jobs', SHARE_OR_STRONGER))
      .map(() => `${fn.file}: ${fn.name} copies a job's project without locking the job`),
  );
}

/** Reviewed public functions that take a retry key and need no claim, by signature, with the reason. */
const RETRY_KEY_EXEMPTIONS: Readonly<Record<string, string>> = {
  'public.get_invoice_created_by_attempt(uuid, uuid, uuid)':
    'a read: it names the invoice an earlier attempt created and writes nothing',
  'public.book_goods_receipt(uuid, uuid, uuid, uuid, jsonb, jsonb, timestamp with time zone, text, text, text, uuid)':
    'a SECURITY DEFINER write, which security_boundaries.sql forbids to reach claim_write_attempt (service_role executes it); under an advisory lock on its key it compares the full request and refuses a changed one (goods_receipt_idempotency_conflict)',
  'public.receive_supplier_invoice(uuid, uuid, uuid, uuid, text, text, text, jsonb, uuid[], text, jsonb, jsonb)':
    'hands its key to register_supplier_invoice, which claims it after the actor check in the same transaction; a second claim here would refuse that one. Creating the document before it is refused for a repeated id (already_finalized)',
};

const RETRY_KEY = /^p_(?:[a-z_0-9]*attempt_key|idempotency_key|operation_id)$/;
const CLAIM =
  /\bapp_private\.claim_write_attempt\s*\(\s*([a-z_0-9]+)\s*,\s*([a-z_0-9]+)\s*,\s*([a-z_0-9]+)\s*,\s*'([^']*)'/g;

// A guard named to raise when the actor may not act. A predicate answers whether; `perform` would
// discard its answer, so it guards only as `if not <predicate>(…) then raise`.
const GUARD = String.raw`(?:lock_[a-z_0-9]*actor[a-z_0-9]*|assert_[a-z_0-9]+|require_[a-z_0-9]+)`;
const PREDICATE = String.raw`(?:[a-z_0-9]*_)?(?:is|has|can)_[a-z_0-9]+`;
const CALLEE = String.raw`(?:app_private|public)\.`;

// What may precede the claim in its statement: it runs whenever the statement does.
const STANDALONE_CLAIM = /^\s*(?:begin\s+)?(?:perform\s+|[a-z_][a-z_0-9]*\s*:=\s*)$/;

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

/** Public functions whose retry key no claim guards, keyed by signature, with what is missing. */
function unclaimedAttempts(functions: readonly DatabaseFunction[]): Map<string, string> {
  const problems = new Map<string, string>();
  for (const fn of functions) {
    const key = fn.parameters.find((name) => RETRY_KEY.test(name));
    if (!fn.name.startsWith('public.') || !key) continue;
    const operation = fn.name.slice('public.'.length);
    const code = outsideQuotes(fn.body);
    // A call spelled inside a string or an EXECUTE claims nothing.
    const claim = [...fn.body.matchAll(CLAIM)].find((match) => code.startsWith('app_private', match.index));
    if (!claim) {
      problems.set(fn.signature, `${fn.file}: takes ${key} and claims no attempt`);
      continue;
    }
    const [, , actor = '', claimedKey, claimedOperation] = claim;
    if (claimedKey !== key || claimedOperation !== operation) {
      problems.set(
        fn.signature,
        `${fn.file}: claims ${claimedKey} as '${claimedOperation}', not ${key} as '${operation}'`,
      );
    } else if (!actorCheckedBefore(code, claim.index, actor)) {
      problems.set(fn.signature, `${fn.file}: claims its attempt before it checks ${actor}`);
    } else if (/\breturn\b/.test(code.slice(0, claim.index))) {
      problems.set(fn.signature, `${fn.file}: returns before it claims its attempt`);
    } else if (
      openBlocks(code.slice(0, claim.index)) !== 0 ||
      !STANDALONE_CLAIM.test(code.slice(code.lastIndexOf(';', claim.index) + 1, claim.index))
    ) {
      problems.set(fn.signature, `${fn.file}: claims its attempt on one branch only`);
    }
  }
  return problems;
}

// A scalar state column, or a state field of a selected record, used in a later decision.
const STATE_COLUMN = /^(?:[a-z_][a-z_0-9]*_)?(?:status|state)$/;
const SELECT_INTO =
  /\bselect\s+([^;]*?)\s+into\s+(?:strict\s+)?([^;]*?)\s+from\s+public\.([a-z_][a-z_0-9]*)(?![a-z_0-9]|\s*\()[^;]*/g;
const STATE_WRITE = new RegExp(
  `${UPDATE.source}|\\b(?:insert\\s+into|delete\\s+from)\\s+(?:public\\.)?[a-z_][a-z_0-9]*\\b`,
);
function stateReadAlias(read: string, table: string): string {
  const alias = new RegExp(String.raw`\bfrom\s+public\.${table}\s+(?:as\s+)?([a-z_][a-z_0-9]*)`).exec(
    read,
  )?.[1];
  return alias && !NOT_AN_ALIAS.test(alias) ? alias : table;
}
type SelectedState = { reference: string; column: string; variable: string };
/** References to state columns of the first table, paired with the variables receiving them. */
function selectedStates(
  selection: string,
  targets: string,
  table: string,
  read: string,
  tail: string,
): SelectedState[] {
  const tableAlias = stateReadAlias(read, table);
  const variables = splitTopLevel(targets);
  return splitTopLevel(selection).flatMap((column, index) => {
    const variable = variables[index];
    if (!variable || !/^[a-z_][a-z_0-9]*$/.test(variable)) return [];
    const parts = column.trim().split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[0] !== tableAlias)) return [];
    const name = parts.at(-1) ?? '';
    if (name === '*')
      return [
        ...tail.matchAll(
          new RegExp(String.raw`\b${variable}\.((?:[a-z_][a-z_0-9]*_)?(?:status|state))\b`, 'g'),
        ),
      ].map((match) => ({
        reference: String.raw`\b${variable}\.${match[1]}\b`,
        column: match[1] ?? '',
        variable,
      }));
    return STATE_COLUMN.test(name)
      ? [{ reference: String.raw`\b${variable}\b`, column: name, variable }]
      : [];
  });
}
/** The outer predicate only. A subquery cannot supply the outer write's comparison. */
function statePredicate(statement: string): string | undefined {
  return outerLevel(statement)
    .split(/\bwhere\b/)[1]
    ?.split(/\b(?:for|returning|order|group|limit|offset|then)\b/)[0]
    ?.trim();
}
/** The outer predicate's terms, with the table's qualifier removed and spaces dropped. */
function selectorTerms(statement: string, qualifier: string): string[] {
  return (statePredicate(statement) ?? '')
    .replace(new RegExp(String.raw`\b${qualifier}\.`, 'g'), '')
    .split(/\band\b/)
    .map((term) => term.replace(/\s+/g, ''));
}
const STATE_SELECTOR = /^(?:id|organization_id)=[a-z_][a-z_0-9]*(?:\.[a-z_][a-z_0-9]*)?$/;
/** Plain id selectors, optionally narrowed by organization, on one source: another can empty the lock. */
function stateRowsCovered(lock: string, read: string, table: string): boolean {
  if (/\b(?:limit|offset|skip|union)\b/.test(lock)) return false;
  const source = outerLevel(lock)
    .split(/\bfrom\b/)[1]
    ?.split(/\b(?:where|for|order|group)\b/)[0]
    ?.trim();
  if (!new RegExp(String.raw`^public\.${table}(?:\s+(?:as\s+)?[a-z_][a-z_0-9]*)?$`).test(source ?? ''))
    return false;
  const terms = (statement: string): string[] => selectorTerms(statement, stateReadAlias(statement, table));
  const held = terms(lock);
  const decided = terms(read.slice(read.search(/\bselect\b/)));
  const keyed = !/\bor\b/.test(read) && held.some((term) => term.startsWith('id='));
  return keyed && held.every((term) => STATE_SELECTOR.test(term) && decided.includes(term));
}
/** A later same-table write compares the state with the exact value it read, on the plain id it read. */
function stateComparedOnWrite(tail: string, read: string, table: string, state: SelectedState): boolean {
  const readIds = selectorTerms(read, stateReadAlias(read, table)).filter(
    (term) => term.startsWith('id=') && STATE_SELECTOR.test(term),
  );
  const write = new RegExp(String.raw`\b(?:update|delete\s+from)\s+(?:public\.)?${table}\b[^;]*`, 'g');
  const writes = [...tail.matchAll(STATE_WRITE_GLOBAL)];
  // One guarded write cannot make a second, unguarded write safe.
  return (
    writes.length > 0 &&
    writes.every((item) => {
      write.lastIndex = 0;
      const statement = write.exec(statementAt(tail, item.index))?.[0];
      const where = statement ? statePredicate(statement) : undefined;
      const target = new RegExp(
        String.raw`^(?:update|delete\s+from)\s+(?:public\.)?${table}\b(?:\s+(?:as\s+)?([a-z_][a-z_0-9]*))?`,
      ).exec(statement ?? '')?.[1];
      const alias = target && !NOT_AN_ALIAS.test(target) ? target : table;
      return (
        !!where &&
        !/\b(?:or|case)\b/.test(where) &&
        selectorTerms(statement ?? '', alias).some((term) => readIds.includes(term)) &&
        new RegExp(
          String.raw`(?:^|\band)\s*(?:${alias}\.)?${state.column}\s*=\s*${state.reference}(?=\s*(?:and\b|returning\b|$))`,
        ).test(where)
      );
    })
  );
}
const STATE_WRITE_GLOBAL = new RegExp(STATE_WRITE.source, 'g');
/** A top-level lock before the read protects the state, even when that read has no lock clause. */
function stateLockedBefore(code: string, index: number, table: string, read: string): boolean {
  let start = 0;
  return code
    .slice(0, index)
    .split(';')
    .some((statement) => {
      const locked =
        openBlocks(code.slice(0, start) + statement.slice(0, statement.search(/\b(?:select|perform)\b/))) ===
          0 &&
        locksTable(statement, table, SHARE_OR_STRONGER) &&
        stateRowsCovered(statement, read, table);
      start += statement.length + 1;
      return locked;
    });
}
/** State-dependent writes and trigger guards whose first state read has no protecting lock. */
function unlockedStateDecisions(functions: readonly DatabaseFunction[]): Map<string, string> {
  const problems = new Map<string, string>();
  for (const fn of functions) {
    const code = outsideQuotes(fn.body);
    for (const read of code.matchAll(SELECT_INTO)) {
      const [, selection = '', targets = '', table = ''] = read;
      // A skipped row leaves the state null, and the later write waits for that row and writes.
      if (
        (locksTable(read[0], table, SHARE_OR_STRONGER) && !/\bskip\s+locked\b/.test(read[0])) ||
        stateLockedBefore(code, read.index, table, read[0])
      )
        continue;
      const after = code.slice(read.index + read[0].length);
      if (!STATE_WRITE.test(after) && !fn.isTrigger) continue;
      const states = selectedStates(selection, targets, table, read[0], after);
      for (const { reference, column, variable } of states) {
        const rereads = [...after.matchAll(SELECT_INTO)].filter((next) =>
          splitTopLevel(next[2] ?? '').includes(variable),
        );
        const replaced = rereads.find(
          (next) => openBlocks(code.slice(0, read.index + read[0].length + next.index)) === 0,
        );
        const tail = after.slice(0, replaced?.index);
        const decided = [...tail.matchAll(/\b(?:if|elsif|when)\b([^;]*?)\bthen\b/g)].some((condition) =>
          new RegExp(reference).test(condition[1] ?? ''),
        );
        const simpleCase = new RegExp(String.raw`\bcase\s+${reference}\s+when\b`).test(tail);
        if (
          (!decided && !simpleCase) ||
          (!fn.isTrigger &&
            !rereads.some((next) => STATE_WRITE.test(after.slice(next.index))) &&
            stateComparedOnWrite(after, read[0], table, { reference, column, variable }))
        )
          continue;
        problems.set(`${fn.signature}::${table}`, `${fn.file}: reads ${table} state before its lock`);
      }
    }
    // An EXISTS predicate checks state without a variable too. Locking only rows already matching
    // the predicate misses a row whose uncommitted update would make it match (app#539).
    for (const read of code.matchAll(
      /\b(?:if|elsif)\s+(?:not\s+)?exists\s*\(\s*select\b[^;]*?\bfrom\s+public\.([a-z_][a-z_0-9]*)(?![a-z_0-9]|\s*\()[^;]*?\bthen\b/g,
    )) {
      const table = read[1] ?? '';
      const qualifier = stateReadAlias(read[0], table);
      const field = String.raw`(?:[a-z_][a-z_0-9]*_)?(?:status|state)\b`;
      if (
        !new RegExp(String.raw`\b${qualifier}\.${field}`).test(read[0]) &&
        !new RegExp(String.raw`(?<![a-z_0-9.])${field}`).test(read[0])
      )
        continue;
      if (!fn.isTrigger && !STATE_WRITE.test(code.slice(read.index + read[0].length))) continue;
      if (stateLockedBefore(code, read.index, table, read[0])) continue;
      problems.set(
        `${fn.signature}::${table}`,
        `${fn.file}: checks ${table} state in EXISTS before its lock`,
      );
    }
  }
  return problems;
}
const planted = (sql: string): DatabaseFunction[] => latestDatabaseFunctions([{ file: 'planted.sql', sql }]);
const committed = latestDatabaseFunctions(committedMigrations());

describe('database functions lock what they decide on', () => {
  test('a version bump locks its row and names the expected version or a retry key', () => {
    const problems = unguardedVersionBumps(committed);
    const unexplained = [...problems].filter(([key]) => !(key in VERSION_BUMP_EXEMPTIONS));
    expect(
      unexplained.map(([key, problem]) => `${key}: ${problem}`),
      'Read the row `for update` before the bump and take p_expected_version or a retry key (docs/technical/code-quality.md, "Write related rows")',
    ).toEqual([]);
    const stale = Object.keys(VERSION_BUMP_EXEMPTIONS).filter((key) => !problems.has(key));
    expect(stale, 'An exemption the rule no longer needs: delete it').toEqual([]);
  });

  test('a clock event is written with the employee record locked', () => {
    expect(unlockedClockEvents(committed)).toEqual([]);
  });

  test("a job's project is copied with the job locked", () => {
    expect(unlockedJobProjectCopies(committed)).toEqual([]);
  });

  test('a state-dependent write reads the state under a row lock or compares it on write', () => {
    const problems = unlockedStateDecisions(committed);
    const waiting = new Set(Object.keys(unlockedStateReads));
    expect(
      [...problems].filter(([key]) => !waiting.has(key)).map(([key, problem]) => `${key}: ${problem}`),
      'Read the state `for update` or `for share` before deciding, or compare the read state in the write WHERE (docs/technical/code-quality.md, "Write related rows")',
    ).toEqual([]);
    expect(
      [...waiting].filter((key) => !problems.has(key)),
      'Delete resolved entries from unlocked-state-reads.json',
    ).toEqual([]);
  });

  test('a retry key is claimed after the actor check', () => {
    const problems = unclaimedAttempts(committed);
    const waiting = new Set<string>(unclaimedRetryKeys);
    const unexplained = [...problems].filter(
      ([signature]) => !waiting.has(signature) && !(signature in RETRY_KEY_EXEMPTIONS),
    );
    expect(
      unexplained.map(([name, problem]) => `${name}: ${problem}`),
      'After the actor check, call app_private.claim_write_attempt(p_organization_id, p_actor_id, <the key>, \'<the function name>\', <the request as jsonb>) (docs/technical/code-quality.md, "Write related rows")',
    ).toEqual([]);
    const stale = [...waiting, ...Object.keys(RETRY_KEY_EXEMPTIONS)].filter(
      (signature) => !problems.has(signature),
    );
    expect(stale, 'A function now claims its retry key: delete it from unclaimed-retry-keys.json').toEqual(
      [],
    );
  });
});

// Each probe against the flagged code of a review finding and its landed fix.
describe('the probes catch the flagged code', () => {
  const withoutPlanLock = (migrations: readonly Migration[]): Migration[] =>
    migrations.filter((migration) => !migration.file.includes('_lock_the_onboarding_plan_while_'));

  test('an onboarding plan bumped without its lock fails, and the plan lock passes', () => {
    const before = unguardedVersionBumps(latestDatabaseFunctions(withoutPlanLock(committedMigrations())));
    expect(before.get('public.acknowledge_personnel_item_review_base::personnel_onboarding_plans')).toContain(
      'locks no personnel_onboarding_plans row first',
    );
    expect(
      unguardedVersionBumps(committed).has(
        'public.acknowledge_personnel_item_review_base::personnel_onboarding_plans',
      ),
    ).toBe(false);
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
    ].join('\n');
    expect([...unguardedVersionBumps(planted(sql)).keys()]).toEqual([
      'public.unkeyed::plans',
      'public.unlocked::plans',
      'public.other_locked::plans',
    ]);
  });

  test('SQL text inside a string or a dollar quote locks nothing', () => {
    const sql = (lock: string): string => `create function public.quoted(p_id uuid, p_expected_version bigint)
      returns void language plpgsql as $$ begin ${lock};
      update public.plans set version = version + 1 where id = p_id; end $$;`;
    expect([
      ...unguardedVersionBumps(planted(sql("raise notice 'select 1 from public.plans for update'"))).keys(),
    ]).toEqual(['public.quoted::plans']);
    expect([
      ...unguardedVersionBumps(
        planted(sql("raise notice 'it''s; select 1 from public.plans for update'")),
      ).keys(),
    ]).toEqual(['public.quoted::plans']);
    expect([
      ...unguardedVersionBumps(planted(sql('execute $q$select 1 from public.plans for update$q$'))).keys(),
    ]).toEqual(['public.quoted::plans']);
    expect([
      ...unguardedVersionBumps(planted(sql('perform 1 from public.plans where id = p_id for update'))).keys(),
    ]).toEqual([]);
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
      expect([...unlockedStateDecisions(planted(source)).keys()], source).toEqual([
        'app_private.guard_issued_invoice_lines()::invoices',
      ]);
    }
    expect(unlockedStateDecisions(planted(sql(lock))).size).toBe(0);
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
    for (const source of rejected) expect(unlockedStateDecisions(planted(source)).size, source).toBe(1);
    for (const source of accepted) expect(unlockedStateDecisions(planted(source)).size, source).toBe(0);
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
      unclaimedAttempts(planted(sql(slots))).get(
        'public.record_client_price_condition(uuid, uuid, uuid, uuid, integer)',
      );

    expect(problem({})).toBe('planted.sql: takes p_attempt_key and claims no attempt');
    expect(problem({ afterCheck: claim() })).toBeUndefined();
    expect(problem({ beforeCheck: claim() })).toBe(
      'planted.sql: claims its attempt before it checks p_actor_id',
    );
    // A member read or a predicate whose answer decides nothing is no actor check.
    for (const check of [
      '  perform 1 from public.organization_members member where member.user_id = p_actor_id;',
      '  perform app_private.p1_24_has_effective_access(p_organization_id, p_actor_id);',
      '  if app_private.is_org_admin(p_organization_id, p_actor_id) then null; end if;',
      '  perform app_private.get_user_admin_or_manager_org_ids(p_actor_id);',
      '  if p_material_discount_tenths = 0 then perform app_private.lock_office_actor(p_organization_id, p_actor_id); end if;',
    ]) {
      expect(problem({ check, afterCheck: claim() }), check).toBe(
        'planted.sql: claims its attempt before it checks p_actor_id',
      );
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
    ).toBe('planted.sql: claims its attempt before it checks p_actor_id');
    // A claim on one branch leaves the other one unclaimed.
    expect(problem({ afterCheck: `  if p_material_discount_tenths = 0 then\n${claim()}\n  end if;` })).toBe(
      'planted.sql: claims its attempt on one branch only',
    );
    // A claim inside a `case` statement branch runs on that branch only; one after `end case` always runs.
    const guarded = '  perform app_private.lock_office_actor(p_organization_id, p_actor_id);';
    expect(
      problem({
        check: guarded,
        afterCheck: `  case when p_material_discount_tenths = 0 then null; else perform 1;\n${claim()}\n  end case;`,
      }),
    ).toBe('planted.sql: claims its attempt on one branch only');
    expect(
      problem({
        check: guarded,
        afterCheck: `  case when p_material_discount_tenths = 0 then null; else perform 1; end case;\n${claim()}`,
      }),
    ).toBeUndefined();
    // A claim inside an expression may be skipped as well.
    expect(
      problem({
        afterCheck: claim()
          .replace('perform ', 'v_earlier := case when p_material_discount_tenths = 0 then ')
          .replace(/;$/, ' else null end;'),
      }),
    ).toBe('planted.sql: claims its attempt on one branch only');
    // A repeat answered before the claim compares nothing.
    expect(problem({ afterReplay: claim() })).toBe('planted.sql: returns before it claims its attempt');
    expect(problem({ afterCheck: claim('save_offer_content') })).toBe(
      "planted.sql: claims p_attempt_key as 'save_offer_content', not p_attempt_key as 'record_client_price_condition'",
    );
    expect(problem({ afterCheck: `  raise notice '${claim().replaceAll("'", "''")}';` })).toBe(
      'planted.sql: takes p_attempt_key and claims no attempt',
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
    expect([...unclaimedAttempts(planted(sql)).keys()]).toEqual(['public.reserve(uuid, uuid)']);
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
