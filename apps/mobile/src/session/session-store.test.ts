import { describe, expect, test } from 'bun:test';
import { ANNA, memoryVault, meOf, ORGANIZATION, tokensOf } from './fixtures';
import { createSessionStore } from './session-store';

const session = { ...tokensOf(ANNA, 'anna'), organizationId: ORGANIZATION, me: meOf(ANNA) };

describe('the session at rest', () => {
  test('the file holds neither a token, the person nor its key, and the key store alone holds the key', async () => {
    const { phone, vault } = memoryVault();
    const store = createSessionStore(vault);
    await store.save(session, 'new');
    const file = Buffer.from(phone.file ?? []);
    expect(file.length).toBeGreaterThan(0);
    for (const secret of [
      session.accessToken,
      session.refreshToken,
      session.userId,
      ORGANIZATION,
      'Anna Beispiel',
      phone.key ?? '',
    ])
      for (const encoding of ['utf8', 'base64'] as const)
        expect(file.includes(Buffer.from(secret, encoding)), secret).toBe(false);
    expect(phone.key).not.toContain('anna');
    expect(await store.load()).toEqual(session);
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
      await store.save(session, 'new');
      damage(phone);
      expect(await store.load()).toBeNull();
    }
  });

  test('a session stored without an organization still opens', async () => {
    const { phone, vault } = memoryVault();
    const before = tokensOf(ANNA, 'anna');
    phone.key = await vault.createKey();
    phone.file = await vault.encrypt(JSON.stringify(before), phone.key);
    expect(await createSessionStore(vault).load()).toEqual({ ...before, organizationId: null, me: null });
  });

  test('an answer about the person that this app cannot read is none, and the organization stays', async () => {
    const { phone, vault } = memoryVault();
    phone.key = await vault.createKey();
    phone.file = await vault.encrypt(JSON.stringify({ ...session, me: { userId: ANNA } }), phone.key);
    expect(await createSessionStore(vault).load()).toEqual({ ...session, me: null });
  });

  test('a sign-in takes a new key even if the old one could not be deleted; a renewal keeps it', async () => {
    const { phone, vault } = memoryVault();
    const store = createSessionStore({ ...vault, deleteKey: () => Promise.reject(new Error('busy')) });
    await store.save(session, 'new');
    const first = { ...phone };
    await store.save(session, 'current');
    expect(phone.key).toBe(first.key);
    await store.clear();
    await store.save(session, 'new');
    expect(phone.key).not.toBe(first.key);
    phone.file = first.file;
    expect(await store.load()).toBeNull();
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
      await store.save(session, 'new');
      await store.clear();
      expect(await store.load()).toBeNull();
    }
    const stuck = createSessionStore({ ...memoryVault().vault, deleteKey: fail, deleteFile: fail });
    expect(stuck.clear()).rejects.toThrow('could not be deleted');
  });

  test('a marked session is none, and the key store is not even asked', async () => {
    const { vault } = memoryVault();
    const store = createSessionStore(vault);
    await store.save(session, 'new');
    store.markEnded();
    const locked = createSessionStore({ ...vault, readKey: () => Promise.reject(new Error('locked')) });
    expect(await locked.load()).toBeNull();
  });

  test('a marked session stays ended when its file only looked deleted', async () => {
    const { phone, vault } = memoryVault();
    const store = createSessionStore({
      ...vault,
      deleteKey: () => Promise.reject(new Error('busy')),
      // Expo calls a file it cannot read missing, so there is nothing to delete.
      deleteFile: async () => undefined,
    });
    await store.save(session, 'new');
    store.markEnded();
    await store.clear();
    expect(phone.file).not.toBeNull();
    expect(await createSessionStore(vault).load()).toBeNull();
  });
});
