import { isJsonRecord } from '@/lib/supabase/json';
import type { RealtimeChangeEvent } from './events';
import { TRANSACTION_STAMPED_TABLES } from './tables';

/**
 * The echo of a person's own save (docs/technical/realtime-and-caching.md,
 * "Client freshness contract"). A revalidating Server Action renders the route into its
 * response after its write committed, so the Realtime events of that write carry nothing the
 * new props lack. Every row a transaction writes in a stamped table shares
 * the transaction's start time as `updated_at`, so the stamps of the rows a
 * save returns name its transactions. A start time is no unique identity: two
 * transactions can start in one microsecond. A stamped update is covered only when its
 * stamp is one the save returned and its row is one the save named (a row's
 * `id` or a reference such as `jobId`): a route refresh would render the same
 * data again. A synthetic catch-up and an event of an
 * unstamped table refresh as before. A stamp read during the save names a
 * transaction that committed even earlier, so recording every stamp of the
 * result is safe too.
 *
 * A planned line returns only its new id. That covers its INSERT alone.
 * Later updates must still refresh the page.
 *
 * The echo can arrive before the save's response. Stamped events wait up
 * to one hold from the save's start. Only an event the running save names
 * can wait one hold from arrival instead because its answer renders that row.
 * A mismatch still goes through the shared scheduler.
 *
 * A tick on a checklist answers with its saved row and renders no page. So it
 * holds and covers only its own row, which the list shows, and the touch of a
 * lead's holding (`work_leads`) in its transaction, which adds nothing to the
 * page the tick was made on. A page left before the tick learns of it from
 * `savedTicks` when Back shows it again (hooks/use-realtime-router-refresh.ts).
 */
const OWN_SAVE_HOLD_MS = 1_000;
/** How long a recorded stamp covers its echo; the echo lands within about a second. */
const OWN_WRITE_STAMP_LIFETIME_MS = 60_000;
/** Bounds the walk over a save's result. */
const RESULT_WALK_DEPTH = 4;
const RESULT_WALK_VALUES = 500;

const STAMPED_TABLES: ReadonlySet<string> = new Set(TRANSACTION_STAMPED_TABLES);
const TIMESTAMP_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}(?::?\d{2})?)$/;

/**
 * A Postgres `timestamptz` text as epoch seconds and microseconds, so the
 * Realtime and the PostgREST spelling of one instant compare equal. Null for
 * anything else. The fraction is taken as written, so a value a client cut to
 * milliseconds never matches its database spelling.
 */
function transactionStamp(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = TIMESTAMP_PATTERN.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute, second, fraction = '', zone = 'Z'] = match;
  const offsetMinutes =
    zone === 'Z'
      ? 0
      : (zone.startsWith('-') ? -1 : 1) *
        (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(zone.includes(':') ? 4 : 3) || '0'));
  const epochSeconds =
    Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second)) /
      1000 -
    offsetMinutes * 60;
  return `${epochSeconds}.${fraction.padEnd(6, '0')}`;
}

type SaveRecord = {
  stamps: Set<string>;
  rowIds: Set<string>;
  at: number;
  /** The save covers only the UPDATE of its one row in this table. */
  updateOf?: 'job_instruction_items' | 'jobs';
};

function isRowReference(key: string): boolean {
  return key === 'id' || key.endsWith('Id') || key.endsWith('_id');
}

function collectSave(value: unknown, depth: number, save: SaveRecord, budget: { left: number }): void {
  if (depth > RESULT_WALK_DEPTH || budget.left <= 0 || value === null || typeof value !== 'object') return;
  budget.left -= 1;
  if (Array.isArray(value)) {
    for (const item of value) collectSave(item, depth + 1, save, budget);
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (key === 'updatedAt' || key === 'updated_at') {
      const stamp = transactionStamp(entry);
      if (stamp) save.stamps.add(stamp);
    } else if (typeof entry === 'string' && isRowReference(key)) save.rowIds.add(entry);
    else collectSave(entry, depth + 1, save, budget);
  }
}

type SaveTarget =
  | { table: 'job_instruction_items' | 'jobs'; id: string }
  | { table: 'job_material_lines'; jobId: string; itemId: string };

type SaveMatch = (event: RealtimeChangeEvent) => boolean;
type RunningSave = { deadline: number; target: SaveMatch | undefined };

/** A change of a held lead row; the holding names no step, so only its stamp tells whose write it was. */
function isLeadTouch(event: RealtimeChangeEvent): boolean {
  return event.table === 'work_leads' && event.eventType === 'UPDATE';
}

function matchesTarget(event: RealtimeChangeEvent, target: SaveTarget): boolean {
  if (!event.new) return false;
  if (target.table === 'job_instruction_items' && isLeadTouch(event)) return true;
  if (event.table !== target.table) return false;
  return target.table !== 'job_material_lines'
    ? event.eventType === 'UPDATE' && event.new.id === target.id
    : event.eventType === 'INSERT' &&
        event.new.job_id === target.jobId &&
        event.new.item_id === target.itemId;
}

type OwnWriteRegistry = {
  /** Records the transaction stamps and row ids a save returned, and returns the result. */
  recorded: <Result>(result: Result, now?: number) => Result;
  /** Awaits a save, records its result and releases the events held while it ran. */
  track: <Result>(save: Promise<Result>, target?: SaveTarget) => Promise<Result>;
  /** A held event is judged once on settlement or at its deadline. */
  heldForSave: (event: RealtimeChangeEvent, then: () => void) => boolean;
  /** True for a saved row at its returned stamp or the INSERT of a newly planned line. */
  covers: (event: RealtimeChangeEvent, now?: number) => boolean;
  /** How many ticks this tab saved, for a page that was away while they were. */
  savedTicks: () => number;
  /** Waits for the ticks running now; true when one of them was saved. */
  runningTicksSaved: () => Promise<boolean>;
};

/** Route renders share one set of holds. A live view holds only its own saves. */
export function createSaveHolds(): {
  begin: (target?: SaveMatch) => () => void;
  heldForSave: OwnWriteRegistry['heldForSave'];
} {
  const runningSaves = new Set<RunningSave>();
  // Only saves running on arrival may hold the event. When there is a specific
  // match, an unrelated task (including the outer dialog) cannot keep it waiting.
  let held: Array<{
    event: RealtimeChangeEvent;
    then: () => void;
    deadline: number;
    waitingFor: Map<RunningSave, number>;
  }> = [];
  // An event waits once. Every listener's copy of one event waits together; once released, the
  // event is judged and never held again for a newer save.
  const released = new WeakSet<RealtimeChangeEvent>();
  let releaseTimer: ReturnType<typeof setTimeout> | null = null;
  const judge = (waiting: typeof held): void => {
    for (const { event } of waiting) released.add(event);
    for (const { then } of waiting) then();
  };
  const schedule = (): void => {
    if (releaseTimer !== null) clearTimeout(releaseTimer);
    releaseTimer = null;
    if (held.length === 0) return;
    const next = Math.min(...held.map((entry) => entry.deadline));
    releaseTimer = setTimeout(
      () => {
        const now = Date.now();
        const due = held.filter((entry) => entry.deadline <= now);
        held = held.filter((entry) => entry.deadline > now);
        schedule();
        judge(due);
      },
      Math.max(0, next - Date.now()),
    );
  };
  const release = (finished: RunningSave): void => {
    runningSaves.delete(finished);
    const now = Date.now();
    const ready: typeof held = [];
    held = held.filter((entry) => {
      if (entry.waitingFor.delete(finished)) entry.deadline = Math.max(...entry.waitingFor.values());
      if (entry.deadline > now) return true;
      ready.push(entry);
      return false;
    });
    schedule();
    judge(ready);
  };
  const heldForSave: OwnWriteRegistry['heldForSave'] = (event, then) => {
    if (!event.new || !STAMPED_TABLES.has(event.table) || released.has(event)) return false;
    const now = Date.now();
    const recent = new Map<RunningSave, number>();
    const matching = new Map<RunningSave, number>();
    for (const save of runningSaves) {
      const expires = save.deadline + (save.target ? OWN_SAVE_HOLD_MS : 0);
      if (now >= expires) runningSaves.delete(save);
      else if (save.target?.(event)) {
        matching.set(save, Math.min(expires, now + OWN_SAVE_HOLD_MS));
      } else if (now < save.deadline && !save.target) {
        // A tick, a status change or an individual material booking never holds unrelated events.
        recent.set(save, save.deadline);
      }
    }
    const waitingFor = matching.size ? matching : recent;
    if (!waitingFor.size) return false;
    held.push({ event, then, waitingFor, deadline: Math.max(...waitingFor.values()) });
    schedule();
    return true;
  };
  return {
    begin: (target) => {
      const running = { deadline: Date.now() + OWN_SAVE_HOLD_MS, target };
      runningSaves.add(running);
      return () => release(running);
    },
    heldForSave,
  };
}

/** Counts each saved tick, so a page that was away learns that it missed one. */
function createTickCount() {
  let saved = 0;
  const running = new Set<Promise<boolean>>();
  /** Counts a tick once it settles. Without an answer, or without the saved row, it may still be saved. */
  const settle = async (save: Promise<unknown>): Promise<boolean> => {
    const isSaved = await save.then(
      (result) => isJsonRecord(result) && (result.success === true || result.error === 'fetch_failed'),
      () => true,
    );
    if (isSaved) saved += 1;
    return isSaved;
  };
  return {
    saved: () => saved,
    runningSaved: async () => (await Promise.all(running)).includes(true),
    /** Follows one tick; the returned call waits until it is counted. */
    follow: (save: Promise<unknown>) => {
      const tick = settle(save);
      running.add(tick);
      return async () => {
        await tick;
        running.delete(tick);
      };
    },
  };
}

function createOwnWriteRegistry(): OwnWriteRegistry {
  let saves: SaveRecord[] = [];
  const insertedLines = new Map<string, number>();
  const ticks = createTickCount();
  const { begin, heldForSave } = createSaveHolds();
  const recorded = <Result>(result: Result, now = Date.now(), target?: SaveTarget): Result => {
    const save: SaveRecord = { stamps: new Set(), rowIds: new Set(), at: now };
    if (target?.table === 'jobs' || target?.table === 'job_instruction_items') {
      // The answer names its own transaction. The rest of it can name other rows, and a later
      // change of this row by a colleague, so none of that is recorded.
      const stampKey = target.table === 'jobs' ? 'jobUpdatedAt' : 'tickedAt';
      const stamp = isJsonRecord(result) && result.success === true && transactionStamp(result[stampKey]);
      if (stamp) {
        save.updateOf = target.table;
        save.rowIds.add(target.id);
        save.stamps.add(stamp);
      }
    } else collectSave(result, 0, save, { left: RESULT_WALK_VALUES });
    saves = saves.filter((earlier) => now - earlier.at <= OWN_WRITE_STAMP_LIFETIME_MS);
    for (const [id, at] of insertedLines)
      if (now - at > OWN_WRITE_STAMP_LIFETIME_MS) insertedLines.delete(id);
    if (save.stamps.size && save.rowIds.size) saves.push(save);
    return result;
  };
  return {
    recorded: (result, now) => recorded(result, now),
    track: async (save, target) => {
      const release = begin(target && ((event) => matchesTarget(event, target)));
      const tickCounted = target?.table === 'job_instruction_items' ? ticks.follow(save) : null;
      try {
        const result = recorded(await save, Date.now(), target);
        if (
          target?.table === 'job_material_lines' &&
          isJsonRecord(result) &&
          result.success === true &&
          typeof result.lineId === 'string'
        ) {
          insertedLines.set(result.lineId, Date.now());
        }
        return result;
      } finally {
        await tickCounted?.();
        release();
      }
    },
    heldForSave,
    savedTicks: ticks.saved,
    runningTicksSaved: ticks.runningSaved,
    covers: (event, now = Date.now()) => {
      if (!event.new || !STAMPED_TABLES.has(event.table)) return false;
      const stamp = transactionStamp(event.new.updated_at);
      const rowId = event.new.id;
      if (typeof rowId !== 'string') return false;
      if (event.table === 'job_material_lines' && event.eventType === 'INSERT') {
        const at = insertedLines.get(rowId);
        if (at !== undefined && now - at <= OWN_WRITE_STAMP_LIFETIME_MS) return true;
      }
      if (!stamp) return false;
      return saves.some(
        (save) =>
          now - save.at <= OWN_WRITE_STAMP_LIFETIME_MS &&
          save.stamps.has(stamp) &&
          // The transaction of a tick also touches the open holding of the project's lead.
          ((isLeadTouch(event) && save.updateOf === 'job_instruction_items') ||
            ((!save.updateOf || (event.table === save.updateOf && event.eventType === 'UPDATE')) &&
              save.rowIds.has(rowId))),
      );
    },
  };
}

/** This browser tab's own saves. */
export const ownWrites: OwnWriteRegistry = createOwnWriteRegistry();
