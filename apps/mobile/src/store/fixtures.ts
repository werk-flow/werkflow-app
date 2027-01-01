import { Database as Sqlite } from 'bun:sqlite';
import { randomBytes } from 'node:crypto';
import type { FieldSyncToday } from '@werkflow/contracts/today';
import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import { ANNA, ORGANIZATION } from '../session/fixtures';
import type { Database, DatabaseParts } from './device-store';

/** A day until midnight in Berlin with one job, in which every object of the contract stands. */
export const todayOf = (userId: string, organizationId = ORGANIZATION): FieldSyncToday => ({
  version: '1',
  berlinDate: '2026-12-23',
  validUntil: '2026-12-23T23:00:00.000Z',
  userId,
  organizationId,
  assignments: [
    {
      jobId: 'c0000000-0000-4000-8000-000000000001',
      jobNumber: null,
      title: 'Heizung warten',
      requestedOutcome: null,
      plannedWorkingMinutes: null,
      visits: [{ startAt: null, endAt: null }],
      customerName: null,
      customerPhone: null,
      siteName: null,
      siteAddress: null,
      accessNotes: null,
      contactName: null,
      contactRole: null,
      contactPhone: null,
      project: { name: 'Neubau', projectNumber: 'PRJ-1' },
      instructions: [
        {
          id: 'd0000000-0000-4000-8000-000000000001',
          content: 'Filter wechseln',
          groupLabel: null,
          notes: null,
          required: true,
          done: false,
        },
      ],
    },
  ],
});

/** `todayOf`, as the phone keeps it. */
export const keptOf = (userId: string, confirmedAt: string | null = '2026-12-23T07:30:00.000Z') => ({
  day: todayOf(userId),
  confirmedAt,
});

/** The work pack of one of the day's jobs until midnight in Berlin, with nothing in its lists. */
export const packOf = (
  jobId: string,
  { userId, organizationId }: { userId: string; organizationId: string } = {
    userId: ANNA,
    organizationId: ORGANIZATION,
  },
): FieldWorkPack => {
  const none = { items: [], overflow: false };
  return {
    version: '1',
    confirmedAt: '2026-12-23T08:00:00.000Z',
    validUntil: '2026-12-23T23:00:00.000Z',
    userId,
    organizationId,
    job: {
      id: jobId,
      jobNumber: null,
      title: 'Heizung warten',
      requestedOutcome: null,
      priority: 'mittel',
      plannedDate: null,
      plannedTime: null,
      plannedWorkingMinutes: null,
      customerName: null,
      customerPhone: null,
      siteName: null,
      siteAddress: null,
      accessNotes: null,
      contactName: null,
      contactRole: null,
      contactPhone: null,
      project: null,
    },
    executionState: 'not_started',
    executionVersion: 0,
    nextAction: 'start',
    instructions: none,
    evidence: none,
    documents: none,
    materialLines: none,
    ownTime: none,
    blockers: none,
  };
};

/**
 * What a statement that reads a damaged page behind the first one ends with, measured with the SQLCipher of
 * expo-sqlite and a file with changed bytes. `zeros`: it ends well, and the text holds zeros.
 */
export const DAMAGES = [
  'Error code 11: database disk image is malformed',
  'Error code 1: SQL logic error',
  'zeros',
] as const;

/**
 * A phone in memory with a real SQLite. SQLCipher is played: it names its version and refuses a key
 * that is not the file's, in SQLite's words. That the built app holds the real one, e2e/run.ts proves.
 */
export function memoryDatabase() {
  const phone: {
    key: string | null;
    file: { sqlite: Sqlite; key: string | null; damage?: (typeof DAMAGES)[number] } | null;
    cipher: boolean;
    /** Sees each statement first, and may throw in its place. */
    meddle: (sql: string) => void;
    connections: number;
  } = { key: null, file: null, cipher: true, meddle: () => undefined, connections: 0 };

  function connect(): Database {
    const file = (phone.file ??= { sqlite: new Sqlite(':memory:'), key: null });
    let key: string | null = null;
    /** After a page that failed its check, SQLCipher gives this connection nothing more of the file. */
    let failed = false;
    phone.connections += 1;
    async function run<T>(sql: string, work: () => T): Promise<T> {
      phone.meddle(sql);
      const given = /^PRAGMA key = "x'(.*)'"$/.exec(sql)?.[1];
      if (given) key = given;
      else if (sql !== 'PRAGMA cipher_version') {
        // SQLite without SQLCipher ignores a key, and takes an encrypted file for no database.
        if (phone.cipher) file.key ??= key;
        if (file.key !== (phone.cipher ? key : null) || failed)
          throw new Error('Error code 26: file is not a database');
        failed = file.damage !== undefined && /^(SELECT|INSERT|DELETE|PRAGMA quick_check)/.test(sql);
        if (failed && file.damage !== 'zeros' && !sql.startsWith('PRAGMA')) throw new Error(file.damage);
      }
      return work();
    }
    return {
      exec: (sql) => run(sql, () => void file.sqlite.run(sql)),
      run: (sql, values) => run(sql, () => void file.sqlite.query(sql).run(...values)),
      first: (sql, values = []) =>
        run(sql, () =>
          sql === 'PRAGMA cipher_version' && phone.cipher
            ? { cipher_version: '4.17.0 community' }
            : failed
              ? { snapshot: '\0\0', quick_check: '*** in database main ***' }
              : file.sqlite.query(sql).get(...values),
        ),
      all: (sql, values) => run(sql, () => file.sqlite.query(sql).all(...values)),
      close: async () => {
        // What a connection had not committed is gone with it, as when the phone ends the app.
        if (file.sqlite.inTransaction) file.sqlite.run('ROLLBACK');
        phone.connections -= 1;
      },
    };
  }

  let refusals: string | null = null;
  let timeStops: string | null = null;
  const parts: DatabaseParts = {
    readRefusals: async () => refusals,
    writeRefusals: async (value) => void (refusals = value),
    readTimeStops: async () => timeStops,
    writeTimeStops: async (value) => void (timeStops = value),
    readKey: async () => phone.key,
    writeKey: async (key) => void (phone.key = key),
    deleteKey: async () => void (phone.key = null),
    createKey: async () => randomBytes(32).toString('hex'),
    fileExists: async () => phone.file !== null,
    open: async () => connect(),
    deleteFile: async () => void (phone.file = null),
  };
  return { phone, parts };
}

/** What `work` failed with. */
export const failureOf = (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => 'no failure',
    (error: unknown) => error,
  );
