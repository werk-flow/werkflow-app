import { CONTRACT_SESSION_COOKIE } from './supabase-contract-env';

// A session as the browser client stores it, for specs that open a page signed in. Its tokens are unsigned.

const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');

/** Far from any run's clock, so no spec depends on it. */
const VALID_UNTIL = Date.UTC(2100, 0, 1) / 1000;
export const LONG_EXPIRED = Date.UTC(2020, 0, 1) / 1000;

/** An unsigned token shaped like an Auth access token; the client reads its expiry and subject. */
export function accessToken(account: string, expiresAt = VALID_UNTIL): string {
  const claims = {
    sub: account,
    aud: 'authenticated',
    role: 'authenticated',
    exp: expiresAt,
  };
  return `${part({ alg: 'HS256', typ: 'JWT' })}.${part(claims)}.${part({ unsigned: true })}`;
}

/** What Auth answers for a session of `account`; one that is `LONG_EXPIRED` the client refreshes first. */
export const contractSession = (account: string, expiresAt = VALID_UNTIL) => ({
  access_token: accessToken(account, expiresAt),
  refresh_token: 'stored-refresh',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: expiresAt,
  user: {
    id: account,
    aud: 'authenticated',
    role: 'authenticated',
    app_metadata: {},
    user_metadata: {},
    created_at: '2026-01-01T00:00:00.000Z',
  },
});

export const sessionCookie = (session: ReturnType<typeof contractSession>) => ({
  name: CONTRACT_SESSION_COOKIE,
  value: `base64-${part(session)}`,
  url: 'http://localhost',
});
