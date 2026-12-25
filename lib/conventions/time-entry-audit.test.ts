// Rule test: a database function that changes or deletes recorded time records who did it.
import { expect, test } from 'bun:test';
import {
  committedMigrations,
  type DatabaseFunction,
  latestDatabaseFunctions,
  outsideQuotes,
} from './database-functions';
import { listProductSources, parseProductSource } from './product-sources';

// Tier 2 for "Direct changes of recorded time" (docs/features/time-tracking.md). A function that updates or
// deletes time_entries calls app_private.record_time_entry_changes after its last such write, so the event
// shows the state it leaves. App code changes no entry on its own: it calls such a function. Out of reach: SQL
// built for EXECUTE, a write through a cascade, an insert that updates on conflict, and app code that keeps the
// table reference in a variable.

/** Reviewed functions, with the reason their change needs no event. Shrink only. */
const OTHERWISE_RECORDED: Readonly<Record<string, string>> = {
  'public.review_time_entries':
    'decides a pending entry and changes no time; the entry itself keeps who decided and when (reviewed_by, reviewed_at)',
  'public.withdraw_pending_time_entries':
    'removes the caller’s own entries nobody approved yet, and keeps each in its own ledger, time_entry_withdrawals',
};

const CHANGES_ENTRIES =
  /\b(?:update\s+(?:only\s+)?|delete\s+from\s+(?:only\s+)?|merge\s+into\s+)(?:public\.)?time_entries\b/g;
const RECORDS = /\bperform\s+app_private\.record_time_entry_changes\s*\(/g;

const changesEntries = ({ body }: DatabaseFunction): boolean =>
  outsideQuotes(body).search(CHANGES_ENTRIES) >= 0;

/** Whether the function records its changes, after the last of them. */
function recordsItsChanges({ body }: DatabaseFunction): boolean {
  const code = outsideQuotes(body);
  const last = (pattern: RegExp): number => [...code.matchAll(pattern)].at(-1)?.index ?? -1;
  return last(RECORDS) > last(CHANGES_ENTRIES);
}

const functionsOf = (sql: string): DatabaseFunction[] =>
  latestDatabaseFunctions([{ file: 'supabase/migrations/1_example.sql', sql }]);

test('every function that changes recorded time records who changed whose time', () => {
  const writers = latestDatabaseFunctions(committedMigrations()).filter(changesEntries);
  const unrecorded = writers.filter((fn) => !recordsItsChanges(fn)).map(({ name }) => name);
  // An entry without its function, or one that records by now, is stale.
  expect(unrecorded.sort()).toEqual(Object.keys(OTHERWISE_RECORDED).sort());
  expect(writers.length).toBeGreaterThan(unrecorded.length);
});

test('app code neither updates nor deletes a recorded entry directly', () => {
  const direct = listProductSources(['app', 'lib', 'packages']).filter((file) =>
    /from\('time_entries'\)\s*\.(?:update|upsert|delete)\(/.test(parseProductSource(file).text),
  );
  expect(direct).toEqual([]);
});

test('a change without a record, or recorded before the last write, is found', () => {
  const define = (body: string) =>
    functionsOf(
      `create function public.example() returns void language plpgsql as $$ begin ${body} end; $$;`,
    );
  const record = 'perform app_private.record_time_entry_changes(p_actor_id, p_organization_id, v_before);';
  const remove = 'delete from public.time_entries where id = p_id;';
  const verdict = (body: string) => define(body).map((fn) => changesEntries(fn) && !recordsItsChanges(fn));
  expect(verdict(remove)).toEqual([true]);
  expect(verdict('update time_entries set job_id = null;')).toEqual([true]);
  expect(verdict(`${record} ${remove}`)).toEqual([true]);
  expect(verdict(`${remove} ${record}`)).toEqual([false]);
  expect(verdict('insert into public.time_entries (id) values (p_id);')).toEqual([false]);
  expect(verdict('update public.time_entry_audit_events set action = null;')).toEqual([false]);
});
