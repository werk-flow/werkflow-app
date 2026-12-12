// Rule test: a reviewed-set action carries the user's premise into its write predicate.
// check:changed scans app/**/*.ts app/**/*.tsx lib/**/*.ts lib/**/*.tsx supabase/migrations/*.sql
// check:changed scans {components,hooks,packages}/**/*.{ts,tsx}
import { expect, test } from 'bun:test';
import { committedMigrations, latestDatabaseFunctions } from './database-functions';
import { repositorySources } from './module-imports';
import { listProductSources } from './product-sources';
import { unguardedReviewedSetActions } from './reviewed-set-actions';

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

// Deliberate scope decisions: these do not confirm a mutable reviewed set,
// or already have a boundary the source-only scanner cannot follow. Shrink only.
const REVIEWED_ACTION_EXEMPTIONS: Readonly<Record<string, string>> = {
  'lib/ai/files/actions.ts::discardAiFile':
    'Discards one immutable upload by the shown file id through discardUploadedAiFile; no current-set expansion.',
  'lib/ids/basket-actions.ts::discardIdsBasket':
    "Discards exactly the shown basket id; a received basket's lines never change, and discard_ids_basket refuses one no longer empfangen.",
  'lib/inventory/catalog-actions.ts::removeArticleSupplier':
    'Removes exactly the shown supplier-reference id, not a mutable set of references.',
  'lib/org/calendar-actions.ts::removeClosureDay':
    'Deletes exactly the shown closure-day id; closure days have no edit operation.',
  'lib/problem-reports/actions.ts::submitProblemReport':
    'Creates the caller-supplied report, not a submission of existing reviewed rows.',
  'lib/time-accounts/actions.ts::submitTimeAccountAdjustment':
    'parseFormData validates expectedVersion and the RPC compares p_expected_account_version; the scanner follows parse/safeParse only.',
  'lib/work-artifacts/actions.ts::discardUnlinkedWorkArtifactSignature':
    'Discards exactly the named unused signature reservation; the RPC refuses a signature already in use.',
};
const findings = unguardedReviewedSetActions(
  listProductSources(['app', 'lib']),
  repositorySources,
  latestDatabaseFunctions(committedMigrations()),
);
test('confirm, discard, remove, book and submit actions write the rows the user reviewed', () => {
  expect(
    findings.filter((key) => !(key in EXISTING_REVIEWED_SET_GAPS) && !(key in REVIEWED_ACTION_EXEMPTIONS)),
    'Take an expected revision, preview digest or shown ids in the input schema and pass it to the write predicate. Put filters inline on mutations bound to mutable variables (docs/technical/code-quality.md#write-related-rows).',
  ).toEqual([]);
});
test('resolved reviewed-set gaps leave the shrinking list', () => {
  expect(
    [...Object.keys(EXISTING_REVIEWED_SET_GAPS), ...Object.keys(REVIEWED_ACTION_EXEMPTIONS)].filter(
      (key) => !findings.includes(key),
    ),
    'Delete resolved entries from EXISTING_REVIEWED_SET_GAPS.',
  ).toEqual([]);
});
