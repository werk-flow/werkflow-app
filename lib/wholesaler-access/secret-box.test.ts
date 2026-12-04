import { describe, expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { hasWholesalerAccessKey, openSecret, sealSecret, type SecretBinding } from './secret-box';

// A key generated per run; no real login or key appears here.
const generatedKey = () => randomBytes(32).toString('base64');
const KEY_ONE = generatedKey();
const KEY_TWO = generatedKey();
const ENVIRONMENT = { WHOLESALER_ACCESS_KEY: `1:${KEY_ONE}` };

const BINDING: SecretBinding = {
  organizationId: '47700000-0000-4000-8000-000000000010',
  supplierId: '47700000-0000-4000-8000-000000000030',
  field: 'password',
};

function sealed(plaintext = 'Sonnenberg-Passwort-1', binding = BINDING, environment = ENVIRONMENT) {
  const result = sealSecret(plaintext, binding, environment);
  if (!result.ok) throw new Error(result.error);
  return result.sealed;
}

describe('a sealed wholesaler secret', () => {
  test('opens with its own organization, supplier and field', () => {
    const secret = sealed();
    expect(secret.keyVersion).toBe(1);
    expect(secret.ciphertext).not.toContain('Sonnenberg');
    expect(openSecret(secret, BINDING, ENVIRONMENT)).toEqual({ ok: true, value: 'Sonnenberg-Passwort-1' });
  });

  test('opens whatever case the ids were sent in, as the database returns them lowercase', () => {
    const lower = { ...BINDING, supplierId: 'a7700000-0000-4000-8000-00000000003b' };
    const upper = { ...lower, supplierId: lower.supplierId.toUpperCase() };
    expect(openSecret(sealed('x', upper), lower, ENVIRONMENT)).toEqual({ ok: true, value: 'x' });
  });

  test('never repeats a ciphertext for the same value', () => {
    expect(sealed().ciphertext).not.toBe(sealed().ciphertext);
  });

  for (const [what, binding] of [
    ['another organization', { ...BINDING, organizationId: '47700000-0000-4000-8000-000000000011' }],
    ['another supplier', { ...BINDING, supplierId: '47700000-0000-4000-8000-000000000031' }],
    ['another field', { ...BINDING, field: 'client_secret' }],
  ] as const) {
    test(`fails closed when copied to ${what}`, () => {
      expect(openSecret(sealed(), binding, ENVIRONMENT)).toEqual({ ok: false, error: 'secret_unreadable' });
    });
  }

  test('fails closed under a wrong key or an unknown version', () => {
    const secret = sealed();
    expect(openSecret(secret, BINDING, { WHOLESALER_ACCESS_KEY: `1:${KEY_TWO}` })).toEqual({
      ok: false,
      error: 'secret_unreadable',
    });
    expect(openSecret({ ...secret, keyVersion: 2 }, BINDING, ENVIRONMENT)).toEqual({
      ok: false,
      error: 'secret_unreadable',
    });
  });

  test('fails closed when one stored byte changed or the text is cut short', () => {
    const secret = sealed();
    const bytes = Buffer.from(secret.ciphertext, 'base64');
    bytes[14] = (bytes[14] ?? 0) ^ 1;
    expect(openSecret({ ...secret, ciphertext: bytes.toString('base64') }, BINDING, ENVIRONMENT)).toEqual({
      ok: false,
      error: 'secret_unreadable',
    });
    expect(openSecret({ ...secret, ciphertext: 'AAAA' }, BINDING, ENVIRONMENT)).toEqual({
      ok: false,
      error: 'secret_unreadable',
    });
  });

  test('a new first key seals, and the older version still opens its rows', () => {
    const old = sealed();
    const rotated = { WHOLESALER_ACCESS_KEY: `2:${KEY_TWO},1:${KEY_ONE}` };
    expect(openSecret(old, BINDING, rotated)).toEqual({ ok: true, value: 'Sonnenberg-Passwort-1' });
    expect(sealed('neu', BINDING, rotated).keyVersion).toBe(2);
  });
});

describe('without a usable key', () => {
  const missing = [
    ['no variable', {}],
    ['an empty variable', { WHOLESALER_ACCESS_KEY: '  ' }],
    ['no version', { WHOLESALER_ACCESS_KEY: KEY_ONE }],
    ['a short key', { WHOLESALER_ACCESS_KEY: `1:${randomBytes(16).toString('base64')}` }],
    ['a repeated version', { WHOLESALER_ACCESS_KEY: `1:${KEY_ONE},1:${KEY_TWO}` }],
  ] as const;
  for (const [what, environment] of missing) {
    test(`${what} refuses saving and opening by name`, () => {
      expect(hasWholesalerAccessKey(environment)).toBe(false);
      expect(sealSecret('geheim', BINDING, environment)).toEqual({ ok: false, error: 'access_key_missing' });
      expect(openSecret(sealed(), BINDING, environment)).toEqual({ ok: false, error: 'access_key_missing' });
    });
  }
});
