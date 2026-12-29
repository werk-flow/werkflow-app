import { randomBytes } from 'node:crypto';

// Demo accounts have predictable addresses. Generate a fresh password per run
// unless the owner chooses one for local or staging sign-in.
export const DEMO_MEMBER_PASSWORD_ENV = 'DEMO_MEMBER_PASSWORD';

export function resolveDemoMemberPassword(
  target: 'local' | 'staging' | 'prod',
  chosen: string | undefined,
): string {
  if (!chosen) return randomBytes(24).toString('base64url');
  if (target === 'prod') {
    throw new Error(`PROD demo members get a generated password; unset ${DEMO_MEMBER_PASSWORD_ENV}`);
  }
  return chosen;
}
