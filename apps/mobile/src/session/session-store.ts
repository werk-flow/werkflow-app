import { fieldSyncMeSchema } from '@werkflow/contracts/me';
import { uuidSchema } from '@werkflow/contracts/uuid';
import { z } from '@werkflow/contracts/zod';

const tokensSchema = z.object({
  userId: uuidSchema,
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  /** When the access token ends, in seconds since 1970. */
  expiresAt: z.number(),
});

/** What one sign-in gave this phone. */
export type SessionTokens = z.infer<typeof tokensSchema>;

const storedSchema = tokensSchema.extend({
  /** The organization the server confirmed; null before its first answer. */
  organizationId: uuidSchema.nullable().default(null),
  /** The server's last answer about the person, for a start without signal. One this app cannot read is none. */
  me: fieldSyncMeSchema.nullable().default(null).catch(null),
});
export type StoredSession = z.infer<typeof storedSchema>;

/** The parts of the phone the store uses. `phone-vault.ts` fills them with the real ones. */
export type Vault = {
  readKey: () => Promise<string | null>;
  writeKey: (key: string) => Promise<void>;
  deleteKey: () => Promise<void>;
  createKey: () => Promise<string>;
  encrypt: (text: string, key: string) => Promise<Uint8Array>;
  /** Throws when the key or the bytes are not the ones `encrypt` had. */
  decrypt: (bytes: Uint8Array, key: string) => Promise<string>;
  readFile: () => Promise<Uint8Array | null>;
  writeFile: (bytes: Uint8Array) => Promise<void>;
  deleteFile: () => Promise<void>;
};

/**
 * The session at rest: encrypted in a file of the app, its key in the phone's own key store. Some
 * iPhones refuse a longer value in the key store, so only the key lies there (decision 0013).
 */
export function createSessionStore(vault: Vault) {
  /** Null without a session this phone can read. Throws when the key store does not answer. */
  async function load(): Promise<StoredSession | null> {
    const key = await vault.readKey();
    const bytes = await vault.readFile();
    if (key === null || bytes === null) return null;
    try {
      return storedSchema.parse(JSON.parse(await vault.decrypt(bytes, key)));
    } catch {
      // A backup of another phone or a write that broke off: nobody can use it, so the person signs in.
      return null;
    }
  }

  /** A sign-in takes a `new` key, so an older file stays unreadable even if its key could not be deleted. */
  async function save(session: StoredSession, chosen: 'new' | 'current'): Promise<void> {
    let key = chosen === 'new' ? null : await vault.readKey();
    if (key === null) {
      key = await vault.createKey();
      await vault.writeKey(key);
    }
    await vault.writeFile(await vault.encrypt(JSON.stringify(session), key));
  }

  /** Without its key the file is unreadable, so one of the two deletions is enough to end it. */
  async function clear(): Promise<void> {
    const deletions = await Promise.allSettled([vault.deleteKey(), vault.deleteFile()]);
    if (deletions.every((deletion) => deletion.status === 'rejected'))
      throw new Error('The stored session could not be deleted.');
  }

  return { load, save, clear };
}

export type SessionStore = ReturnType<typeof createSessionStore>;
