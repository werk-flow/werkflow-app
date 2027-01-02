// Rule test: every published source of a live read has an invalidation subscription.
// check:changed scans app/**/*.ts app/**/*.tsx components/**/*.ts components/**/*.tsx hooks/**/*.ts lib/**/*.ts supabase/migrations/*.sql
import { expect, test } from 'bun:test';
import { committedMigrations, latestDatabaseFunctions } from './database-functions';
import { subscriptionForRead } from './live-job-pages';
import { liveTableProbe } from './live-view-tables-scan';
import { repositorySources } from './module-imports';
import { listProductSources } from './product-sources';
import { REALTIME_TABLES } from '@/lib/realtime/tables';
import gaps from './live-view-table-gaps.json';

const probe = (() => {
  const files = listProductSources();
  return liveTableProbe({
    files,
    host: repositorySources,
    // profiles is not published, but a view that reads it must listen to profile_signals.
    published: [...REALTIME_TABLES, 'profiles'],
    functions: latestDatabaseFunctions(committedMigrations()),
  });
})();
const findings = probe.scanAll();
const recorded: Readonly<Record<string, readonly string[]>> = gaps;
test('live views subscribe to every published table their readers use', () => {
  expect(
    findings.flatMap((finding) =>
      finding.missing
        .filter((table) => !recorded[finding.site]?.includes(table))
        .map((table) => {
          const event = subscriptionForRead(table, finding.role);
          const fix = event
            ? `add ${event} to tables`
            : `check SELECT or provide a readable signal for ${table}`;
          return `${finding.file}:${finding.line} ${finding.role ?? ''} ${finding.hook}: ${fix}`;
        }),
    ),
    'Add each missing published table to tables. Existing exceptions only shrink; see docs/technical/realtime-and-caching.md#add-a-live-view.',
  ).toEqual([]);
});

test('a live view of the checklist steps names its visit', () => {
  expect(
    probe.stepViewsWithoutVisit(),
    'Pass `visitId: useRouter().bfcacheId`: a tick renders no page, so without it Back shows the count from before the tick.',
  ).toEqual([]);
});

test('resolved live-table gaps leave the shrinking baseline', () => {
  // The existing baseline has one entry per URL. A debt leaves only when both roles are covered.
  const current = Map.groupBy(findings, (finding) => finding.site);
  expect(
    Object.entries(recorded).flatMap(([site, tables]) =>
      tables
        .filter((table) => !current.get(site)?.some((finding) => finding.missing.includes(table)))
        .map((table) => `${site}: remove ${table}`),
    ),
    'Remove resolved entries from live-view-table-gaps.json.',
  ).toEqual([]);
});
