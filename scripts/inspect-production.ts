import { resolve } from 'node:path';

import { supabaseProjectRefs } from '../lib/security/production-access';
import {
  CATALOG_QUERY,
  InspectionFailure,
  LEDGER_QUERY,
  catalogDrift,
  catalogRowsSchema,
  failureMessage,
  ledgerFindings,
  PROD_DENIED,
  ledgerRowsSchema,
  projectTokens,
  readProject,
} from '../lib/security/production-inspection';
import {
  HOSTED_ADVISOR_EXCEPTIONS,
  advisorProblems,
  advisorResponseSchema,
} from '../lib/security/supabase-project-checks';
import { committedMigrationVersions } from '../lib/testing/local-stack/staging-migrations';
import { loadEnvLocal } from '../tests/golden/support/env';

/**
 * Compare ledgers and catalogs with staging. Check production advisor findings against exceptions.
 * It reads staging with DEV_INSPECT_SUPABASE_TOKEN as SUPABASE_ACCESS_TOKEN.
 * Print versions and names only. Exit 1 for a problem or an unverified check.
 */
const label = '[prod:inspect]';
const repositoryRoot = resolve(import.meta.dir, '..');

async function main(): Promise<void> {
  try {
    loadEnvLocal();
    const refs = supabaseProjectRefs(repositoryRoot);
    if (!refs) throw new InspectionFailure('docs/technical/environments.md names no Supabase project refs.');
    const tokens = projectTokens(process.env);
    const prod = { ref: refs.production, token: tokens.production, denied: PROD_DENIED };
    const dev = { ref: refs.dev, token: tokens.dev };
    const query = 'database/query/read-only';
    const [prodLedger, devLedger, prodCatalog, devCatalog, security, performance] = await Promise.all([
      readProject({ ...prod, path: query, query: LEDGER_QUERY, schema: ledgerRowsSchema }),
      readProject({ ...dev, path: query, query: LEDGER_QUERY, schema: ledgerRowsSchema }),
      readProject({ ...prod, path: query, query: CATALOG_QUERY, schema: catalogRowsSchema }),
      readProject({ ...dev, path: query, query: CATALOG_QUERY, schema: catalogRowsSchema }),
      readProject({ ...prod, path: 'advisors/security', schema: advisorResponseSchema }),
      readProject({ ...prod, path: 'advisors/performance', schema: advisorResponseSchema }),
    ]);

    const ledger = ledgerFindings({
      committed: committedMigrationVersions(repositoryRoot),
      prod: prodLedger.map((row) => row.version),
      dev: devLedger.map((row) => row.version),
    });
    console.log(
      `${label} Migration ledger: ${ledger.pending.length === 0 ? 'PROD holds every committed version.' : `pending release: ${ledger.pending.join(', ')}.`}`,
    );

    const drift = catalogDrift(devCatalog, prodCatalog);
    const driftProblems = ledger.matchesDev ? drift : [];
    if (drift.length === 0) console.log(`${label} Schema: production matches staging.`);
    else {
      console.log(
        `${label} Schema: ${drift.length} objects differ from staging${ledger.matchesDev ? ', with identical migration ledgers' : ', expected while staging has unreleased migrations'}:`,
      );
      for (const line of drift) console.log(`  ${line}`);
    }

    const advisors = advisorProblems([...security.lints, ...performance.lints], HOSTED_ADVISOR_EXCEPTIONS, {
      detail: false,
    });
    console.log(
      `${label} Advisors: ${advisors.length === 0 ? 'no finding outside the reviewed exceptions.' : `${advisors.length} findings.`}`,
    );
    for (const line of advisors) console.log(`  ${line}`);

    const problems = [...ledger.problems, ...driftProblems, ...advisors];
    for (const problem of ledger.problems) console.error(`${label} ${problem}`);
    console.log(
      `${label} PROD ${problems.length === 0 ? 'has no problem' : `has ${problems.length} problems`}.`,
    );
    process.exitCode = problems.length === 0 ? 0 : 1;
  } catch (error) {
    console.error(`${label} unverified: ${failureMessage(error)}`);
    process.exitCode = 1;
  }
}

if (import.meta.main) void main();
