/**
 * Compare production and staging Auth settings. Only `--apply` copies production's
 * `mailer_*` and SYNC_EXTRA fields to staging. Migrations omit project settings (decision 0003).
 * The production inspection job supplies read-only production access. For staging it sets
 * SUPABASE_ACCESS_TOKEN from DEV_INSPECT_SUPABASE_TOKEN for comparison or
 * DEV_AUTH_SYNC_SUPABASE_TOKEN for apply. Print field names only in the public log.
 *
 * Exit 0 for parity, 2 for unexpected differences and 1 for a failed run.
 */

import { resolve } from 'node:path';

import { supabaseProjectRefs } from '../lib/security/production-access';
import {
  InspectionFailure,
  PROD_DENIED,
  failureMessage,
  patchProject,
  projectTokens,
  readProject,
} from '../lib/security/production-inspection';
import { z } from '../lib/zod';

const EXPECTED_DIVERGENT = new Set([
  'site_url',
  'uri_allow_list',
  'smtp_user',
  'smtp_pass',
  'smtp_sender_name',
  // Platform-managed internal flag (newer projects have it on; PATCH is a
  // silent no-op). No user-visible auth behavior; not worth chasing.
  'index_worker_ensure_user_search_indexes_exist',
]);

// Staging defaults can differ in mail limits and Auth flags. Copy only reviewed fields.
const SYNC_EXTRA = new Set([
  'rate_limit_email_sent',
  'index_worker_ensure_user_search_indexes_exist',
  'security_update_password_require_reauthentication',
  'smtp_admin_email',
]);

const label = '[auth-sync]';
const configSchema = z.record(z.string(), z.unknown());
const differs = (left: unknown, right: unknown) =>
  JSON.stringify(left ?? null) !== JSON.stringify(right ?? null);

/** Prints the comparison by field name and returns the fields that differ unexpectedly. */
function compare(prod: Record<string, unknown>, dev: Record<string, unknown>): string[] {
  const keys = [...new Set([...Object.keys(prod), ...Object.keys(dev)])].sort();
  const divergent = keys.filter((key) => differs(prod[key], dev[key]));
  const expected = divergent.filter((key) => EXPECTED_DIVERGENT.has(key));
  const unexpected = divergent.filter((key) => !EXPECTED_DIVERGENT.has(key));
  console.log(`${label} Compared ${keys.length} fields of the Auth configuration.`);
  console.log(`${label} Expected environment-specific divergences: ${expected.join(', ') || 'none'}.`);
  console.log(`${label} Unexpected divergences: ${unexpected.join(', ') || 'none'}.`);
  return unexpected;
}

async function main(): Promise<number> {
  const refs = supabaseProjectRefs(resolve(import.meta.dir, '..'));
  if (!refs) throw new InspectionFailure('docs/technical/environments.md names no Supabase project refs.');
  const tokens = projectTokens(process.env);
  const prodCall = {
    ref: refs.production,
    token: tokens.production,
    denied: PROD_DENIED,
    path: 'config/auth',
  };
  const devCall = { ref: refs.dev, token: tokens.dev, path: 'config/auth' };
  const readDev = () => readProject({ ...devCall, schema: configSchema });
  const [prod, dev] = await Promise.all([readProject({ ...prodCall, schema: configSchema }), readDev()]);

  const unexpected = compare(prod, dev);

  if (!process.argv.includes('--apply')) {
    if (unexpected.length > 0)
      console.log(`${label} Read-only run. Apply copies production mail settings to staging.`);
    return unexpected.length === 0 ? 0 : 2;
  }

  // *_custom_contents are derived bookkeeping (which fields are customized);
  // the API rejects them in a PATCH, which silently voids the whole payload.
  const patch = Object.fromEntries(
    Object.keys(prod)
      .filter((key) => !key.endsWith('_custom_contents'))
      .filter((key) => key.startsWith('mailer_') || SYNC_EXTRA.has(key))
      .filter((key) => differs(prod[key], dev[key]))
      .map((key) => [key, prod[key]]),
  );
  const fields = Object.keys(patch);
  if (fields.length === 0) {
    console.log(`${label} Nothing to apply: the mail fields already match PROD.`);
    return unexpected.length === 0 ? 0 : 2;
  }
  console.log(`${label} Patching ${fields.length} staging fields: ${fields.join(', ')}.`);
  await patchProject({ ...devCall, patch, schema: z.unknown() });

  // The config propagates asynchronously; an immediate re-read can be stale.
  await new Promise((done) => setTimeout(done, 8000));
  const after = await readDev();
  const still = fields.filter((key) => differs(after[key], prod[key]));
  if (still.length > 0) {
    console.error(`${label} Still divergent after the PATCH: ${still.join(', ')}.`);
    return 1;
  }
  console.log(`${label} Verified staging mail settings against production.`);
  // Apply copies only the allowed fields; any other difference keeps the run red, as a compare would.
  return compare(prod, after).length === 0 ? 0 : 2;
}

if (import.meta.main) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(`${label} unverified: ${failureMessage(error)}`);
    process.exitCode = 1;
  }
}
