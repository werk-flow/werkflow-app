import 'server-only';

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// Seals a wholesaler login's secrets before they reach the database, and opens
// them only inside the server request that calls the wholesaler
// (werk-flow/werkflow-planning#756, docs/features/inventory.md "Wholesaler
// logins"). AES-256-GCM with a random 12-byte nonce; the stored
// text is base64 of nonce, ciphertext and 16-byte tag. The authenticated data
// binds organization, supplier and field, so a ciphertext copied to another
// row or field fails to open.
//
// `WHOLESALER_ACCESS_KEY` (Vercel, Sensitive, one value per project) holds one
// or more comma-separated `<version>:<key>` entries, each key 32 bytes in
// base64: generate one with `printf '1:%s' "$(openssl rand -base64 32)"`. The
// first entry seals; every entry opens the rows sealed under its version. To
// rotate, put a new version first (`2:<new>,1:<old>`) and redeploy; a login
// sealed under a version that is later dropped must be entered again. Without
// a usable value, saving and using a login refuse by name; nothing else breaks.

const ENVIRONMENT_VARIABLE = 'WHOLESALER_ACCESS_KEY';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

export type SecretField = 'password' | 'client_secret';

export type SecretBinding = {
  organizationId: string;
  supplierId: string;
  field: SecretField;
};

export type SealedSecret = { ciphertext: string; keyVersion: number };

/** The server has no usable key: saving or using a login stops with this reason. */
export type KeyFailure = 'access_key_missing';

type KeyRing = { current: { version: number; key: Buffer }; byVersion: Map<number, Buffer> };

type Environment = Readonly<Record<string, string | undefined>>;

function readKeyRing(environment: Environment): KeyRing | null {
  const value = environment[ENVIRONMENT_VARIABLE]?.trim();
  if (!value) return null;
  const byVersion = new Map<number, Buffer>();
  let current: KeyRing['current'] | null = null;
  for (const entry of value.split(',')) {
    const match = /^\s*([1-9]\d{0,3}):([A-Za-z0-9+/]+={0,2})\s*$/.exec(entry);
    if (!match) return null;
    const version = Number(match[1]);
    const key = Buffer.from(match[2] ?? '', 'base64');
    if (key.length !== KEY_BYTES || byVersion.has(version)) return null;
    byVersion.set(version, key);
    current ??= { version, key };
  }
  return current ? { current, byVersion } : null;
}

/** Whether this server can seal and open logins. A malformed key counts as missing. */
export function hasWholesalerAccessKey(environment: Environment = process.env): boolean {
  return readKeyRing(environment) !== null;
}

/** The ids in their canonical lowercase, as the database returns them, whatever case a caller sent. */
function associatedData(binding: SecretBinding): Buffer {
  const organizationId = binding.organizationId.toLowerCase();
  const supplierId = binding.supplierId.toLowerCase();
  return Buffer.from(
    `werkflow.wholesaler-access.v1\n${organizationId}\n${supplierId}\n${binding.field}`,
    'utf8',
  );
}

export function sealSecret(
  plaintext: string,
  binding: SecretBinding,
  environment: Environment = process.env,
): { ok: true; sealed: SealedSecret } | { ok: false; error: KeyFailure } {
  const ring = readKeyRing(environment);
  if (!ring) return { ok: false, error: 'access_key_missing' };
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', ring.current.key, nonce);
  cipher.setAAD(associatedData(binding));
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return {
    ok: true,
    sealed: {
      ciphertext: Buffer.concat([nonce, body, cipher.getAuthTag()]).toString('base64'),
      keyVersion: ring.current.version,
    },
  };
}

/**
 * Opens a stored secret. A wrong key, an unknown version, another row's or
 * field's ciphertext or a changed byte all fail closed as `secret_unreadable`.
 */
export function openSecret(
  sealed: SealedSecret,
  binding: SecretBinding,
  environment: Environment = process.env,
): { ok: true; value: string } | { ok: false; error: KeyFailure | 'secret_unreadable' } {
  const ring = readKeyRing(environment);
  if (!ring) return { ok: false, error: 'access_key_missing' };
  const key = ring.byVersion.get(sealed.keyVersion);
  const stored = Buffer.from(sealed.ciphertext, 'base64');
  if (!key || stored.length < NONCE_BYTES + TAG_BYTES) return { ok: false, error: 'secret_unreadable' };
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, stored.subarray(0, NONCE_BYTES));
    decipher.setAAD(associatedData(binding));
    decipher.setAuthTag(stored.subarray(stored.length - TAG_BYTES));
    const value = Buffer.concat([
      decipher.update(stored.subarray(NONCE_BYTES, stored.length - TAG_BYTES)),
      decipher.final(),
    ]).toString('utf8');
    return { ok: true, value };
  } catch {
    return { ok: false, error: 'secret_unreadable' };
  }
}
