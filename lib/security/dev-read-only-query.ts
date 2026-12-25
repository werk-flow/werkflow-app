// The one SQL transport to DEV: the Management API's read-only endpoint, which runs a query in a
// read-only transaction. It imports nothing that needs an install, because staging.yml's
// `Check DEV security` job runs on a bare checkout (scripts/check-dev-security.ts). An error names the
// query's label and a status or an error's name, never the token or an answer's body.

const DEV_PROJECT_REF = 'mbkkzuqjbdvzelqvuzcn';
export const DEV_API = `https://api.supabase.com/v1/projects/${DEV_PROJECT_REF}`;
export const DEV_API_TIMEOUT_MS = 30_000;

/** The rows of one SQL query on DEV; any status but 201, and an answer that does not arrive, throws. */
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
    throw new Error(`DEV ${label} query got no answer (${error instanceof Error ? error.name : 'unknown'}).`);
  }
  if (status !== 201) throw new Error(`DEV ${label} query returned HTTP ${status}.`);
  return rows;
}
