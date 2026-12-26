import 'server-only';

import { createHmac, randomInt } from 'node:crypto';

import { getEmailOtpHashSecret } from '@/lib/env/server';
import { hexSha256 } from '@/lib/security/hex-sha256';

// The two capabilities that open a customer's case: the link's token and the code the office reads out.
// The database keeps only their hashes, so a read of the table opens no case.

const TOKEN_SIGNS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
/** 43 of 62 signs carry 256 bits. Letters and digits only, so no messenger ends the link at a sign. */
const TOKEN_LENGTH = 43;

/** Without the signs people confuse: 0 and O, 1 and I, 2 and Z, 5 and S, 8 and B. */
const CODE_SIGNS = 'ACDEFGHJKLMNPQRTUVWXY34679';
const CODE_LENGTH = 8;

function randomSigns(signs: string, length: number): string {
  return Array.from({ length }, () => signs.charAt(randomInt(signs.length))).join('');
}

export type PhotoCaseCapabilities = {
  token: string;
  tokenHash: string;
  code: string;
  codeHash: string;
};

/**
 * A fresh link token and code with their stored forms. The code is short enough to try out against a
 * leaked table, so its hash is keyed with the server's secret; the token is not.
 */
export function newPhotoCaseCapabilities(): PhotoCaseCapabilities {
  const token = randomSigns(TOKEN_SIGNS, TOKEN_LENGTH);
  const code = randomSigns(CODE_SIGNS, CODE_LENGTH);
  return {
    token,
    tokenHash: hexSha256(new TextEncoder().encode(token)),
    code,
    codeHash: createHmac('sha256', getEmailOtpHashSecret())
      .update(`photo-case-code:v1:${code}`)
      .digest('hex'),
  };
}
