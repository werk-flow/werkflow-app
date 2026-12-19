import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { builtStylesheetDrift, describeStylesheetDrift } from '../lib/build/stylesheet-drift';

/**
 * Checks that the build in `.next` ships the stylesheet of app/globals.css as
 * it is on disk (lib/build/stylesheet-drift.ts). Returns the drift's
 * description, or null when the sheet matches. Run alone, it exits 1 on drift.
 */
export async function checkBuiltStylesheet(repositoryRoot: string): Promise<string | null> {
  const drift = await builtStylesheetDrift(repositoryRoot);
  return drift.missing.length || drift.extra.length || drift.moved !== null
    ? describeStylesheetDrift(drift)
    : null;
}

if (import.meta.main) {
  const drift = await checkBuiltStylesheet(realpathSync(resolve(import.meta.dir, '..')));
  if (drift !== null) {
    console.error(`[check-stylesheet] ${drift}`);
    process.exit(1);
  }
  console.log('[check-stylesheet] The built stylesheet matches app/globals.css.');
}
