// The Management API runs staging queries in read-only transactions. Keep this dependency-free
// for staging.yml's `Check staging security` job (scripts/check-staging-security.ts).
// Errors name the query and status or failure type, never the token or response body.

const DEV_PROJECT_REF = 'mbkkzuqjbdvzelqvuzcn';
export const DEV_API = `https://api.supabase.com/v1/projects/${DEV_PROJECT_REF}`;
export const DEV_API_TIMEOUT_MS = 30_000;

/** A staging query requires an HTTP 201 response. */
export async function runDevReadOnlyQuery(
  token: string,
  label: string,
  query: string,
  request: typeof fetch = fetch,
): Promise<unknown> {
  let status: number;
  let rows: unknown;
  try {
    const response = await request(`${DEV_API}/database/query/read-only`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
      signal: AbortSignal.timeout(DEV_API_TIMEOUT_MS),
      redirect: 'error',
      // BUN_CONFIG_VERBOSE_FETCH in the environment would print the Authorization header.
      verbose: false,
    });
    status = response.status;
    if (status === 201) rows = await response.json();
  } catch (error) {
    // The error's text may quote the header or the body, so only its name goes on.
    throw new Error(
      `Staging ${label} query got no answer (${error instanceof Error ? error.name : 'unknown'}).`,
    );
  }
  if (status !== 201) throw new Error(`Staging ${label} query returned HTTP ${status}.`);
  return rows;
}
