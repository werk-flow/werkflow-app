import { assertStagingMigrationsMatch } from '../lib/testing/local-stack/staging-migrations';
import { loadEnvLocal } from '../tests/golden/support/env';

async function main(): Promise<void> {
  try {
    loadEnvLocal();
    await assertStagingMigrationsMatch();
    console.log('[migrations:check] Staging matches the committed migration versions.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (import.meta.main) void main();
