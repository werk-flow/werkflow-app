import { describe, expect, test } from 'bun:test';
import { ANNA, memoryVault, tokensOf } from './fixtures';
import { createSessionStore } from './session-store';

const tokens = tokensOf(ANNA, 'anna');

describe('the session at rest', () => {
  test('the file holds neither a token, the person nor its key, and the key store alone holds the key', async () => {
    const { phone, vault } = memoryVault();
    const store = createSessionStore(vault);
    await store.save(tokens);
    const file = Buffer.from(phone.file ?? []);
    expect(file.length).toBeGreaterThan(0);
    for (const secret of [tokens.accessToken, tokens.refreshToken, tokens.userId, phone.key ?? ''])
      for (const encoding of ['utf8', 'base64'] as const)
        expect(file.includes(Buffer.from(secret, encoding)), secret).toBe(false);
    expect(phone.key).not.toContain('anna');
    expect(await store.load()).toEqual(tokens);
  });

  test('a file without its key, with another key or broken off is no session', async () => {
    for (const damage of [
      (phone: ReturnType<typeof memoryVault>['phone']) => (phone.key = null),
      (phone: ReturnType<typeof memoryVault>['phone']) =>
        (phone.key = Buffer.alloc(32, 7).toString('base64')),
      (phone: ReturnType<typeof memoryVault>['phone']) => (phone.file = phone.file?.subarray(0, 40) ?? null),
      (phone: ReturnType<typeof memoryVault>['phone']) => (phone.file = null),
    ]) {
      const { phone, vault } = memoryVault();
      const store = createSessionStore(vault);
      await store.save(tokens);
      damage(phone);
      expect(await store.load()).toBeNull();
    }
  });

  test('a key store that does not answer is a failure, not a missing session', async () => {
    const { vault } = memoryVault();
    const locked = createSessionStore({ ...vault, readKey: () => Promise.reject(new Error('locked')) });
    expect(locked.load()).rejects.toThrow('locked');
  });

  test('a wipe deletes both, and one failed deletion still leaves nothing readable', async () => {
    const fail = () => Promise.reject(new Error('busy'));
    for (const failing of [{}, { deleteKey: fail }, { deleteFile: fail }]) {
      const { vault } = memoryVault();
      const store = createSessionStore({ ...vault, ...failing });
      await store.save(tokens);
      await store.clear();
      expect(await store.load()).toBeNull();
    }
    const stuck = createSessionStore({ ...memoryVault().vault, deleteKey: fail, deleteFile: fail });
    expect(stuck.clear()).rejects.toThrow('could not be deleted');
  });
});
