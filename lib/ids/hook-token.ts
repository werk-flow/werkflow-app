import { randomBytes } from 'node:crypto';
import { hexSha256 } from '@/lib/security/hex-sha256';

// The one-time token of an IDS Connect return address
// (werk-flow/werkflow-planning#736, design section 3): 32 random bytes in
// base64url, 43 characters, in the path `/api/ids/warenkorb/<token>`. The
// database keeps only its SHA-256, so a read of the table never yields a
// working address. The token is the post's only authority.

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** A fresh token for one shop opening. */
export function newHookToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Whether a path segment has the shape of a hook token; any other is refused before any lookup. */
export function isHookTokenShape(token: string): boolean {
  return TOKEN_PATTERN.test(token);
}

/** The stored form of a token: its SHA-256 in lowercase hex. */
export function hashHookToken(token: string): string {
  return hexSha256(new TextEncoder().encode(token));
}
