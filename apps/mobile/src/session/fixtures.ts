import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { FieldSyncMe } from '@werkflow/contracts/me';
import type { RunningApp } from '../api/field-sync-client';
import type { Auth } from './auth';
import type { EndReason, SessionState } from './session';
import type { SessionTokens, Vault } from './session-store';

// What the tests of the session and its client share: two made-up people, a phone in memory and an
// Auth whose answers a test holds back.

export const ANNA = 'a0000000-0000-4000-8000-000000000001';
export const BEN = 'b0000000-0000-4000-8000-000000000002';
export const ORGANIZATION = '10000000-0000-4000-8000-000000000001';
export const OTHER_ORGANIZATION = '20000000-0000-4000-8000-000000000002';

/** How the app of the tests names itself to the server. */
export const THIS_APP: RunningApp = { platform: 'ios', version: '1.4.0', build: '27' };

export const tokensOf = (userId: string, name: string, endsInSeconds = 3600): SessionTokens => ({
  userId,
  accessToken: `access-${name}`,
  refreshToken: `refresh-${name}`,
  expiresAt: Math.floor(Date.now() / 1000) + endsInSeconds,
});

export const signedOut = (reason: EndReason | null = null): SessionState => ({
  status: 'signedOut',
  reason,
  wipeFailed: false,
});

/** The server's answer about a person who is in both organizations. */
export const meOf = (userId: string, organizationId = ORGANIZATION): FieldSyncMe => ({
  userId,
  name: userId === ANNA ? 'Anna Beispiel' : 'Ben Beispiel',
  organizationId,
  memberships: [
    { organizationId: ORGANIZATION, name: 'Haustechnik Muster', role: 'employee' },
    { organizationId: OTHER_ORGANIZATION, name: 'Bäder Muster', role: 'employee' },
  ],
});

/**
 * A phone in memory: `key` is its key store, `file` the plain storage every backup can read, `mark` the
 * empty file that says the stored session has ended.
 */
export function memoryVault() {
  const phone: { key: string | null; file: Uint8Array | null; mark?: true } = { key: null, file: null };
  const vault: Vault = {
    readKey: async () => phone.key,
    writeKey: async (key) => void (phone.key = key),
    deleteKey: async () => void (phone.key = null),
    createKey: async () => randomBytes(32).toString('base64'),
    encrypt: async (text, key) => {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'base64'), nonce);
      return Buffer.concat([nonce, cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]);
    },
    decrypt: async (bytes, key) => {
      const cipher = createDecipheriv('aes-256-gcm', Buffer.from(key, 'base64'), bytes.subarray(0, 12));
      cipher.setAuthTag(bytes.subarray(-16));
      return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString('utf8');
    },
    readFile: async () => phone.file,
    writeFile: async (bytes) => void (phone.file = bytes),
    deleteFile: async () => {
      if (phone.file === null) throw new Error('does not exist');
      phone.file = null;
    },
    hasMark: () => phone.mark === true,
    writeMark: () => void (phone.mark = true),
    deleteMark: () => void delete phone.mark,
  };
  return { phone, vault };
}

/** An Auth that answers what a test puts in, and notes what it was asked. */
export function scriptedAuth(answers: Partial<Auth>) {
  const calls: string[] = [];
  const unasked = async (): Promise<never> => {
    throw new Error('This test scripted no such answer.');
  };
  const auth: Auth = {
    signIn: async (email, password) => {
      calls.push(`sign in ${email}`);
      return (answers.signIn ?? unasked)(email, password);
    },
    refresh: async (token) => {
      calls.push(`refresh ${token}`);
      return (answers.refresh ?? unasked)(token);
    },
    revoke: async (token) => void calls.push(`revoke ${token}`),
  };
  return { auth, calls };
}

/** Lets everything that is ready run. */
export const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
