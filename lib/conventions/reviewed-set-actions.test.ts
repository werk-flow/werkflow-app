// Rule test: a reviewed-set action carries the user's premise into its write predicate.
// check:changed scans app/**/*.ts app/**/*.tsx lib/**/*.ts lib/**/*.tsx supabase/migrations/*.sql
// check:changed scans {components,hooks,packages}/**/*.{ts,tsx}
import { expect, test } from 'bun:test';
import { CALL_REASON_ROOTS } from './call-reasons';
import { committedMigrations, latestDatabaseFunctions } from './database-functions';
import { repositorySources } from './module-imports';
import { listProductSources } from './product-sources';
import { reviewedSetFindings } from './reviewed-set-actions';

// Existing gaps require level 2 action/domain changes, outside this check's PR.
const EXISTING_REVIEWED_SET_GAPS: Readonly<Record<string, string>> = {
  'lib/inventory/import-actions.ts::bookInventoryImport':
    'Books a batch id, without the previewed matches/prices or their revision.',
  'lib/inventory/stock-count-actions.ts::discardInventoryStockCount':
    'Discards by count id, without the revision of the entries shown.',
  'lib/members/actions.ts::removeMember':
    'Names the member but not the reviewed time-capture/dependency state.',
  'lib/settings/actions.ts::removeProfileAvatar':
    'Reads and clears the current avatar without naming the path shown.',
  'lib/time-corrections/actions.ts::submitTimeCorrection':
    'Loads source snapshots at submission; source ids alone do not bind the reviewed facts.',
};

const { findings, unused } = reviewedSetFindings(
  listProductSources(CALL_REASON_ROOTS['reviewed-set']),
  repositorySources,
  latestDatabaseFunctions(committedMigrations()),
  new Set(Object.keys(EXISTING_REVIEWED_SET_GAPS)),
);
test('confirm, discard, remove, book and submit actions write the rows the user reviewed', () => {
  expect(
    findings.flatMap(({ key, problem }) => (problem === null ? [] : [`${key} ${problem}`])),
    'Take an expected revision, preview digest or shown ids in the input schema and pass it to the write predicate. Put filters inline on mutations bound to mutable variables (docs/technical/code-quality.md#write-related-rows). An action without a reviewed set says why in a `// reviewed-set: <reason> — <why>` comment (reviewed-set-actions.ts).',
  ).toEqual([]);
  expect(unused, 'This comment excuses no action; remove it.').toEqual([]);
});
test('resolved reviewed-set gaps leave the shrinking list', () => {
  expect(
    Object.keys(EXISTING_REVIEWED_SET_GAPS).filter((gap) => !findings.some(({ key }) => key === gap)),
    'Delete resolved entries from EXISTING_REVIEWED_SET_GAPS.',
  ).toEqual([]);
});
