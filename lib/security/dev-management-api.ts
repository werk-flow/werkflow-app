import { DEV_API, DEV_API_TIMEOUT_MS, runDevReadOnlyQuery } from './dev-read-only-query';
import { devAccessToken } from './staging-agent-keys';

// Staging checks use Supabase's Management API. Agent and CI tokens can both query its
// read-only endpoint (dev-read-only-query.ts). Errors name the path and status only.

/** The token of `devAccessToken`; throws where neither the environment nor the key file holds one. */
export function requireDevAccessToken(): string {
  const token = devAccessToken();
  if (!token)
    throw new Error(
      'No staging token: set SUPABASE_ACCESS_TOKEN, or install SUPABASE_DEV_ACCESS_TOKEN in the agent key file (bun run agent-access:check).',
    );
  return token;
}

/** A GET below staging's project, such as `config/auth`; any status but 200 throws. */
export async function readDevProject(path: string, request: typeof fetch = fetch): Promise<unknown> {
  const response = await request(`${DEV_API}/${path}`, {
    headers: { Authorization: `Bearer ${requireDevAccessToken()}` },
    signal: AbortSignal.timeout(DEV_API_TIMEOUT_MS),
    redirect: 'error',
    // BUN_CONFIG_VERBOSE_FETCH in the environment would print the Authorization header.
    verbose: false,
  });
  if (response.status !== 200) throw new Error(`GET ${path} returned HTTP ${response.status}.`);
  return response.json();
}

/** The rows of one SQL query on staging in a read-only transaction, with this machine's token. */
export async function queryDevReadOnly(
  label: string,
  query: string,
  request: typeof fetch = fetch,
): Promise<unknown> {
  return runDevReadOnlyQuery(requireDevAccessToken(), label, query, request);
}
