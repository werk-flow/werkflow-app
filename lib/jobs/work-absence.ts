/**
 * What a job or project read answers when the work is not there for this caller: missing, forbidden, or
 * no session or organization. Every other code is a read that could not complete.
 */
const WORK_ABSENT_CODES: ReadonlySet<string> = new Set([
  'job_not_found',
  'project_not_found',
  'not_authorized',
  'not_authenticated',
  'no_active_org',
]);

/**
 * Whether a refused read says the work is not there for the caller, so the page may leave or ask whether
 * they lead it. A page shows any other code, also one it does not know, as its failed state.
 */
export function isWorkAbsent(error: string): boolean {
  return WORK_ABSENT_CODES.has(error);
}
