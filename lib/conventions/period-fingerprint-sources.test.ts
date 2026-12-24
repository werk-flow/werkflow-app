// Rule test: the period preparation and the period fingerprint know the same source tables.
// check:changed scans lib/**/*.ts packages/*/src/**/*.ts supabase/migrations/*.sql
import { expect, test } from 'bun:test';
import { committedMigrations, latestDatabaseFunctions, withoutComments } from './database-functions';
import { liveTableProbe } from './live-view-tables-scan';
import { repositorySources } from './module-imports';
import { organizationTables } from './query-chains';

// docs/features/time-tracking.md, "Period close": a change of a source after the preparation makes
// the close refuse. A table the preparation reads and the fingerprint does not know lets a month
// close on outdated values without a word, as an approved deletion once did.

/** What the preparation reads and the fingerprint leaves out, each with the reason. */
const LEFT_OUT: Readonly<Record<string, string>> = {
  jobs: 'only the number and project shown beside the minutes',
  projects: 'only the number shown beside the minutes',
  time_accounts: 'an opening or its correction also writes a time_account_events row',
  time_account_policies: 'which policy is the default; its one writer only adds a version to it',
  time_account_policy_credit_rules: 'never change after their policy version, which is known',
  time_account_policy_supplement_rules: 'never change after their policy version, which is known',
  time_account_policy_warning_rules: 'never change after their policy version, which is known',
  time_correction_request_sources: 'never change after their correction, which is known',
};

const migrations = committedMigrations();
// The oldest tables have no `create table` in the migrations, and some later ones no organization_id.
const created = migrations.flatMap(({ sql }) =>
  [...withoutComments(sql).matchAll(/create table (?:if not exists )?public\.([a-z_0-9]+)/gi)].flatMap(
    ([, name]) => (name ? [name] : []),
  ),
);
const tables = [...new Set([...organizationTables(), ...created])];
const PROBE = 'components/period-fingerprint-probe.tsx';
// Every table each read reaches, through all modules and database functions behind it: a live view
// that subscribes to none is told each table it misses.
const PROBE_SOURCE = `
  import { buildTimePeriodPreparation } from '@/lib/time-accounts/period-preparation';
  function View() {
    const prepared = useLiveView({ tables: [], read: () => buildTimePeriodPreparation() });
    const fingerprinted = useLiveView({ tables: [], read: () => admin.rpc('period_fingerprint_probe') });
  }`;
const PROBE_FUNCTION = `create function public.period_fingerprint_probe() returns text language sql as $$
  select app_private.compute_p1_23_source_fingerprint(null, null, null);
$$;`;

const FINGERPRINT = 'app_private.compute_p1_23_source_fingerprint';
// The probe follows a call by name, and an older overload of the whole organization still exists.
const functions = latestDatabaseFunctions([...migrations, { file: 'probe.sql', sql: PROBE_FUNCTION }]).filter(
  ({ name, parameters }) => name !== FINGERPRINT || parameters.length === 3,
);

/** The tables the preparation reads and the ones the fingerprint covers. */
function bothSides(databaseFunctions: typeof functions): [prepared: string[], fingerprinted: string[]] {
  const [preparation, fingerprint] = liveTableProbe({
    files: [PROBE],
    host: (file) => (file === PROBE ? PROBE_SOURCE : repositorySources(file)),
    published: tables,
    functions: databaseFunctions,
  }).scan(PROBE);
  return [[...(preparation?.missing ?? [])], [...(fingerprint?.missing ?? [])]];
}
const [prepared, fingerprinted] = bothSides(functions);

test('both sides are traced to the recorded time they read', () => {
  for (const side of [prepared, fingerprinted])
    expect(side).toEqual(
      expect.arrayContaining(['time_entries', 'time_segments', 'time_correction_applications']),
    );
});

test('the fingerprint knows every table the preparation reads', () => {
  expect(
    prepared.filter((table) => !fingerprinted.includes(table) && !Object.hasOwn(LEFT_OUT, table)),
    'Add the table to app_private.compute_p1_23_source_fingerprint in a migration, only where a month has such a row.',
  ).toEqual([]);
});

test('the preparation reads every table the fingerprint knows', () => {
  expect(fingerprinted.filter((table) => !prepared.includes(table))).toEqual([]);
});

test('a table that is no longer left out leaves the list', () => {
  expect(
    Object.keys(LEFT_OUT).filter((table) => !prepared.includes(table) || fingerprinted.includes(table)),
  ).toEqual([]);
});

test('a table that only the monthly fingerprint drops is missed', () => {
  const [, withoutSickness] = bothSides(
    functions.map((databaseFunction) =>
      databaseFunction.name === `${FINGERPRINT}_base`
        ? {
            ...databaseFunction,
            body: databaseFunction.body.replaceAll('public.sickness_reports', 'public.jobs'),
          }
        : databaseFunction,
    ),
  );
  expect(fingerprinted).toContain('sickness_reports');
  expect(withoutSickness).not.toContain('sickness_reports');
});
