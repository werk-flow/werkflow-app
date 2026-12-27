import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { compareMigrationVersions, migrationVersionFromFileName } from './migration-history';
import { LEDGER_QUERY, ledgerRowsSchema } from '../../security/production-inspection';
import { queryDevReadOnly } from '../../security/dev-management-api';

const STAGING_PROJECT_REF = 'mbkkzuqjbdvzelqvuzcn';

export function validateSupabaseCliLink(linkedProjectRef: string | null): string[] {
  if (linkedProjectRef === null || linkedProjectRef === STAGING_PROJECT_REF) {
    return [];
  }

  return [
    `Supabase CLI targets ${linkedProjectRef}. Link staging (${STAGING_PROJECT_REF}) before running migration commands.`,
  ];
}

function readLinkedProjectRef(repositoryRoot: string): string | null {
  try {
    return readFileSync(resolve(repositoryRoot, 'supabase/.temp/project-ref'), 'utf8').trim();
  } catch (error) {
    // -- Only a missing link is safe. The query pins staging.
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

export function committedMigrationVersions(repositoryRoot = process.cwd()): string[] {
  return readdirSync(resolve(repositoryRoot, 'supabase/migrations'))
    .map(migrationVersionFromFileName)
    .filter((version): version is string => version !== null)
    .sort();
}

async function stagingMigrationVersions(): Promise<string[]> {
  return ledgerRowsSchema
    .parse(await queryDevReadOnly('migration-history', LEDGER_QUERY))
    .map((row) => row.version);
}

export async function stagingMigrationProblems(repositoryRoot = process.cwd()): Promise<string[]> {
  return [
    ...validateSupabaseCliLink(readLinkedProjectRef(repositoryRoot)),
    ...compareMigrationVersions({
      committed: committedMigrationVersions(repositoryRoot),
      remote: await stagingMigrationVersions(),
    }),
  ];
}

export async function assertStagingMigrationsMatch(repositoryRoot = process.cwd()): Promise<void> {
  const problems = await stagingMigrationProblems(repositoryRoot);
  if (problems.length > 0) {
    throw new Error(
      ['Staging migration check failed:', ...problems.map((problem) => `  - ${problem}`)].join('\n'),
    );
  }
}
