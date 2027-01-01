import type { TimeStop, WaitingStops } from '@/outbox/time-stop';
import { createRefusals, type MembershipList, type Refusal } from '@/store/refusals';
import type { Binding } from '@/session/session';
import { createQueue } from '@/store/queue';
import { z } from '@werkflow/contracts/zod';

/** An open database, as far as the store uses one. */
export type Database = {
  exec: (sql: string) => Promise<void>;
  run: (sql: string, values: (string | number | Uint8Array)[]) => Promise<void>;
  /** The first row, or null. */
  first: (sql: string, values?: (string | number)[]) => Promise<unknown>;
  all: (sql: string, values: (string | number)[]) => Promise<unknown[]>;
  close: () => Promise<void>;
};

/** The parts of the phone the store uses. `phone-database.ts` fills them with the real ones. */
export type DatabaseParts = {
  readRefusals: () => Promise<string | null>;
  writeRefusals: (value: string | null) => Promise<void>;
  /** The stops of unsent time, apart: an app version from before them fails on one in the list above. */
  readTimeStops: () => Promise<string | null>;
  writeTimeStops: (value: string | null) => Promise<void>;
  readKey: () => Promise<string | null>;
  writeKey: (key: string) => Promise<void>;
  deleteKey: () => Promise<void>;
  /** 32 random bytes as hexadecimal digits. */
  createKey: () => Promise<string>;
  fileExists: () => Promise<boolean>;
  /** Opens the file, and creates it when there is none. */
  open: () => Promise<Database>;
  deleteFile: () => Promise<void>;
};

/**
 * Why nobody can read what the store holds. `unreadable`: the file or its key is gone, they do not fit
 * each other, or the file is damaged. `unencrypted`: this build has no SQLCipher, so the store wrote
 * nothing. Every other failure, such as a key store that is locked, passes and says nothing about the data.
 */
export class StoreRefusedError extends Error {
  constructor(readonly reason: 'unreadable' | 'unencrypted') {
    super(`The phone's store is ${reason}.`);
  }
}

/**
 * Each entry leads from the schema version before it to its own, counted from 1. An older app version
 * may run on a newer schema after an update was taken back, so an entry only adds what the older code
 * can leave alone (decision 0013, "Local store versions"). Never change an entry that shipped.
 */
const MIGRATIONS: readonly string[] = [
  `CREATE TABLE day_snapshots (
    user_id TEXT NOT NULL,
    organization_id TEXT NOT NULL,
    valid_until INTEGER NOT NULL,
    snapshot TEXT NOT NULL,
    PRIMARY KEY (user_id, organization_id)
  ) STRICT`,
  // `position` is the order of the taps. The formats of `record` and their version are
  // @werkflow/domain's (time-outbox-schema). A record this app cannot read still names its time here.
  `CREATE TABLE time_events (
    position INTEGER PRIMARY KEY AUTOINCREMENT,
    operation_id TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL,
    organization_id TEXT NOT NULL,
    captured_at TEXT NOT NULL,
    record TEXT NOT NULL
  ) STRICT;
  CREATE TABLE time_clocks (
    user_id TEXT NOT NULL,
    organization_id TEXT NOT NULL,
    record TEXT NOT NULL,
    PRIMARY KEY (user_id, organization_id)
  ) STRICT`,
  // The work packs of the day's jobs (pack-store.ts).
  `CREATE TABLE work_packs (
    user_id TEXT NOT NULL,
    organization_id TEXT NOT NULL,
    job_id TEXT NOT NULL,
    valid_until INTEGER NOT NULL,
    saved_at INTEGER NOT NULL,
    day_version TEXT NOT NULL,
    pack TEXT NOT NULL,
    PRIMARY KEY (user_id, organization_id, job_id)
  ) STRICT`,
  // Every operation that is not time (src/operations), and the photos (src/photos). A photo's file is
  // named by its document id. `position` is the order in which the person made them.
  `CREATE TABLE operations (
    position INTEGER PRIMARY KEY AUTOINCREMENT,
    operation_id TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL,
    organization_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    captured_at TEXT NOT NULL,
    payload TEXT NOT NULL,
    state TEXT NOT NULL,
    answer TEXT
  ) STRICT;
  CREATE TABLE photo_cleanup (source TEXT PRIMARY KEY) STRICT;
  CREATE TABLE photos (
    position INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL,
    organization_id TEXT NOT NULL,
    job_id TEXT NOT NULL,
    file_name TEXT NOT NULL,
    content_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    taken_at TEXT NOT NULL,
    state TEXT NOT NULL,
    reason TEXT
  ) STRICT`,
  // The Arbeitsnachweise a person writes (src/reports), and to which one a photo belongs. `since` is when
  // the report came into its state, `changed_at` when its person last changed it.
  `CREATE TABLE reports (
    position INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL,
    organization_id TEXT NOT NULL,
    job_id TEXT NOT NULL,
    form TEXT NOT NULL,
    state TEXT NOT NULL,
    reason TEXT,
    since TEXT NOT NULL,
    changed_at TEXT NOT NULL
  ) STRICT;
  ALTER TABLE photos ADD COLUMN report_id TEXT;
  ALTER TABLE photos ADD COLUMN link_id TEXT`,
  // Material (src/material): the bookings of the person, in the order they were made, and the articles
  // they used lately. The second is a cache and goes with the packs.
  `CREATE TABLE material_bookings (
    position INTEGER PRIMARY KEY AUTOINCREMENT,
    operation_id TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL,
    organization_id TEXT NOT NULL,
    line_id TEXT NOT NULL,
    booking TEXT NOT NULL,
    state TEXT NOT NULL,
    reason TEXT
  ) STRICT;
  CREATE TABLE material_recent (
    user_id TEXT NOT NULL,
    organization_id TEXT NOT NULL,
    saved_at INTEGER NOT NULL,
    articles TEXT NOT NULL,
    PRIMARY KEY (user_id, organization_id)
  ) STRICT`,
  // How a visit ended, as its person reported it (src/visit-outcome): one report per person and job.
  // `gates` is what the server named with its refusal, `since` when the report came into its state.
  `CREATE TABLE visit_outcomes (
    user_id TEXT NOT NULL,
    organization_id TEXT NOT NULL,
    job_id TEXT NOT NULL,
    operation_id TEXT NOT NULL UNIQUE,
    captured_at TEXT NOT NULL,
    payload TEXT NOT NULL,
    state TEXT NOT NULL,
    reason TEXT,
    gates TEXT,
    since TEXT NOT NULL,
    PRIMARY KEY (user_id, organization_id, job_id)
  ) STRICT`,
  // The draft leaves on acceptance. Its customer's evidence stays until its own answer.
  `CREATE TABLE customer_decisions (
    user_id TEXT NOT NULL,
    organization_id TEXT NOT NULL,
    job_id TEXT NOT NULL,
    report_id TEXT NOT NULL UNIQUE,
    revision_id TEXT NOT NULL,
    draft_operation_id TEXT NOT NULL UNIQUE,
    changed_at TEXT NOT NULL,
    draft TEXT NOT NULL,
    wording TEXT NOT NULL,
    operation_id TEXT NOT NULL UNIQUE,
    captured_at TEXT NOT NULL,
    payload TEXT NOT NULL,
    png BLOB,
    progress TEXT NOT NULL,
    lost_at TEXT,
    PRIMARY KEY (user_id, organization_id, job_id, report_id, revision_id)
  ) STRICT;
  CREATE TRIGGER decision_access AFTER UPDATE OF reason ON reports
  WHEN NEW.reason = 'forbidden'
  BEGIN
    UPDATE customer_decisions SET lost_at = NEW.since
    WHERE report_id = NEW.report_id AND user_id = NEW.user_id
      AND organization_id = NEW.organization_id AND lost_at IS NULL;
  END`,
  // An explicit resend renews delivery without changing the recorder's capture time.
  'ALTER TABLE customer_decisions ADD COLUMN resent_at TEXT',
  // When a lost membership stopped a booking. One the server refused by itself has none and stays.
  'ALTER TABLE material_bookings ADD COLUMN lost_at TEXT',
  // A picker claim from an older app says nothing about files left by the previous person.
  'ALTER TABLE reports ADD COLUMN picker_emptied_at TEXT',
];

/** Stands before a key whose database is not finished yet: it holds nothing that could be lost. */
const UNFINISHED = 'new:';
const cipherSchema = z.object({ cipher_version: z.string().min(1) });
const checkSchema = z.object({ quick_check: z.string() });
const versionSchema = z.object({ user_version: z.number().int() });

/** SQLite's own words for a file that a wrong key opens, and for a damaged one. */
const saysUnreadable = (error: unknown): boolean =>
  error instanceof Error && /file is not a database|database disk image is malformed/.test(error.message);

/**
 * What a failure on `database` means: a store nobody can read, or the failure itself. SQLCipher checks each
 * page as it is read. A damaged one comes back as zeros, so the statement ends as `malformed`, as `SQL logic
 * error` or even well. From then on the connection takes its own file for no database, and that is asked here.
 */
async function meaningOf(error: unknown, database: Database): Promise<unknown> {
  // Without SQLCipher every encrypted file looks damaged, and the right build still reads it.
  if (error instanceof StoreRefusedError) return error;
  const unreadable =
    saysUnreadable(error) || (await database.first('PRAGMA user_version').then(() => false, saysUnreadable));
  return unreadable ? new StoreRefusedError('unreadable') : error;
}

/** Reads every page, also those behind the first one, which is all that opening a file reads. */
async function checkWhole(database: Database): Promise<void> {
  const { quick_check: found } = checkSchema.parse(await database.first('PRAGMA quick_check(1)'));
  if (found !== 'ok') throw new StoreRefusedError('unreadable');
}

/** Runs `work` as one step: all of it is in the file afterwards, or none. */
export async function inTransaction(database: Database, work: () => Promise<void>): Promise<void> {
  await database.exec('BEGIN IMMEDIATE');
  try {
    await work();
    await database.exec('COMMIT');
  } catch (error) {
    // SQLite may have rolled back by itself. The first error is the one that says why.
    await database.exec('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

async function migrate(database: Database, from: number, migrations: readonly string[]): Promise<void> {
  if (from >= migrations.length) return;
  await inTransaction(database, async () => {
    for (const migration of migrations.slice(from)) await database.exec(migration);
    await database.exec(`PRAGMA user_version = ${migrations.length}`);
  });
}

/**
 * The phone's one encrypted database (decision 0013, "Local data on a lost phone"). It never replaces
 * a store it cannot read with an empty one: only `replace` does, when the person asks for it.
 */
export function createDeviceStore(parts: DatabaseParts, migrations = MIGRATIONS) {
  let opened: Database | null = null;
  const refusals = createRefusals(parts, inTransaction);
  const stopListeners = new Set<() => void>();
  const timeStops = createRefusals(
    { readRefusals: () => parts.readTimeStops(), writeRefusals: (value) => parts.writeTimeStops(value) },
    inTransaction,
    () => {
      for (const listener of stopListeners) listener();
    },
  );
  let damaged = false;
  const listeners = new Set<() => void>();
  const discarded = new Set<() => void>();
  /** Everything runs one after the other: the connection is shared, so a transaction would take in others' writes. */
  const inTurn = createQueue();

  async function unlock(database: Database, key: string, finished: boolean): Promise<void> {
    await database.exec(`PRAGMA key = "x'${key}'"`);
    // SQLite without SQLCipher ignores the key without a word and would write plain text.
    if (!cipherSchema.safeParse(await database.first('PRAGMA cipher_version')).success)
      throw new StoreRefusedError('unencrypted');
    // A deleted row leaves nothing behind in the file.
    await database.exec('PRAGMA secure_delete = ON');
    const { user_version: version } = versionSchema.parse(await database.first('PRAGMA user_version'));
    // A finished store has a schema. Without one, something emptied the file.
    if (finished && version === 0) throw new StoreRefusedError('unreadable');
    await migrate(database, version, migrations);
    if (!finished) await parts.writeKey(key);
  }

  async function open(): Promise<Database> {
    const stored = await parts.readKey();
    const finished = stored !== null && !stored.startsWith(UNFINISHED);
    // A key without its file is a reinstall on the iPhone, a file without its key a restored backup.
    if ((await parts.fileExists()) ? stored === null : finished) throw new StoreRefusedError('unreadable');
    const key = stored?.replace(UNFINISHED, '') ?? (await parts.createKey());
    if (stored === null) await parts.writeKey(`${UNFINISHED}${key}`);
    const database = await parts.open();
    try {
      await unlock(database, key, finished);
      return database;
    } catch (error) {
      const meaning = await meaningOf(error, database);
      await database.close().catch(() => undefined);
      throw meaning;
    }
  }

  async function run<T>(work: (database: Database) => Promise<T>): Promise<T> {
    const database = (opened ??= await open());
    try {
      return await work(database);
    } catch (error) {
      const meaning = await meaningOf(error, database);
      if (meaning instanceof StoreRefusedError) {
        if (meaning.reason === 'unreadable' && !damaged) {
          damaged = true;
          for (const listener of listeners) listener();
        }
        opened = null;
        await database.close().catch(() => undefined);
      }
      throw meaning;
    }
  }

  /** Runs `work`, or `instead` when nobody can read the store. */
  const runOr = (work: (database: Database) => Promise<void>, instead: () => Promise<void>): Promise<void> =>
    run(work).catch((error: unknown) => {
      if (!(error instanceof StoreRefusedError) || error.reason !== 'unreadable') throw error;
      return instead();
    });
  /**
   * If the file goes and the key does not, the store stays unreadable, and the next tap deletes the key.
   */
  async function discard(): Promise<void> {
    await parts.deleteFile();
    for (const listener of discarded) listener();
    await parts.deleteKey();
  }

  const rememberRefusal = (refusal: Refusal, onSettled?: () => void) =>
    inTurn(async () => {
      // A locked secure store still leaves the in-memory refusal for this process.
      await refusals.remember(refusal, onSettled).catch(() => undefined);
      await run(refusals.apply);
    });

  return {
    rememberRefusal,
    revokeReports: (
      { userId, organizationId }: Pick<Binding, 'userId' | 'organizationId'>,
      documentId?: string,
    ) => rememberRefusal({ userId, organizationId, documentId, since: new Date().toISOString() }),
    /** Stops what a person has unsent in each organization that a confirmed list of theirs does not name. */
    revokeUnlisted: ({
      userId,
      memberships,
    }: Pick<MembershipList, 'userId' | 'memberships'>): Promise<void> => {
      const list = { userId, memberships, since: new Date().toISOString() };
      return inTurn(async () => {
        refusals.compare(list);
        await run(refusals.apply);
      });
    },
    useAfterRefusals: <T>(work: (database: Database) => Promise<T>) =>
      inTurn(() =>
        run(async (database) => {
          await refusals.apply(database);
          return work(database);
        }),
      ),
    /** Keeps a stop the database did not take: beside it, and at least in the open app. The next use stores it. */
    rememberTimeStop: (stop: TimeStop): Promise<void> =>
      inTurn(() => timeStops.remember(stop).catch(() => undefined)),
    /** As `use`, for unsent time: a stop that still cannot be stored fails nothing, and `work` gets it. */
    useWithTimeStops: <T>(work: (database: Database, waiting: WaitingStops) => Promise<T>): Promise<T> =>
      inTurn(() =>
        run(async (database) => {
          await timeStops.apply(database).catch(() => undefined);
          return work(database, timeStops.timeStops());
        }),
      ),
    /** Calls `listener` once the phone knows the stops that waited since an earlier run. What was read before lacks them. */
    onTimeStops(listener: () => void): void {
      stopListeners.add(listener);
    },
    /** A day read can succeed even when a page of the outbox is damaged. */
    damaged: () => damaged,
    onDiscard(listener: () => void): void {
      discarded.add(listener);
    },
    onDamage(listener: () => void): void {
      listeners.add(listener);
    },
    /** Runs `work` alone on the open database. Throws `StoreRefusedError` when nobody can read the store. */
    use: <T>(work: (database: Database) => Promise<T>): Promise<T> => inTurn(() => run(work)),
    /**
     * Runs `deletion`. A store it cannot read stays with its key, because unsent time may lie in it: only the
     * person's tap deletes that. The app reads nothing of it to anybody.
     */
    wipe: (deletion: (database: Database) => Promise<void>): Promise<void> =>
      inTurn(async () => {
        if (!opened && !(await parts.fileExists())) return;
        await runOr(deletion, async () => undefined);
      }),
    /** Deletes a store nobody can read and starts an empty one. A readable store stays as it is. */
    replace: (): Promise<void> =>
      inTurn(async () => {
        await runOr(checkWhole, async () => {
          await discard();
          opened = await open();
        });
        damaged = false;
      }),
  };
}

export type DeviceStore = ReturnType<typeof createDeviceStore>;
