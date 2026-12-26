// Counts how often an action waits for the database, over the world of
// action-boundary-world.ts. All requests that are in flight together are
// answered together, so one round is one wait in a row. Call it after
// `installActionWorld` and before the action under test is imported.
import { mock } from 'bun:test';
import { EMPTY_HOLIDAY_CALENDAR } from '@/lib/personnel/targets';
import type { ActionWorld } from './action-boundary-world';
import { createInMemoryAdmin } from './in-memory-admin';

type Row = Record<string, unknown>;

export type RequestWaits = {
  /** The requests of each wait, sorted: a table, `rpc/<function>`, or the name of a check. */
  rounds: string[][];
  /** Top-level ordering requested from the database, independent of the fixture's table order. */
  orders: Array<{ table: string; column: string; ascending: boolean }>;
  /**
   * Requests that lose their connection; `<name>#2` is only the second request of that name.
   * The calendar's reader throws then; the others answer an error.
   */
  failing: Set<string>;
  /** Forgets the counted requests, the failures and the identity check of the last call. */
  reset: () => void;
};

/** Joins requests that are in flight together into rounds, and answers each round at once. */
function countRounds(onRound: (names: string[]) => void): (name: string) => Promise<void> {
  let pending: Array<{ name: string; release: () => void }> = [];
  /** Answers the round once no further request joined it over several turns of the event loop. */
  const answerWhenIdle = (seen: number, idleTurns: number): void => {
    setImmediate(() => {
      if (pending.length !== seen) return answerWhenIdle(pending.length, 0);
      if (idleTurns < 5) return answerWhenIdle(seen, idleTurns + 1);
      const round = pending;
      pending = [];
      onRound(round.map(({ name }) => name).toSorted());
      for (const { release } of round) release();
    });
  };
  /** Joins the current round and resolves when the round is answered. */
  return (name) =>
    new Promise((release) => {
      pending.push({ name, release });
      if (pending.length === 1) answerWhenIdle(1, 0);
    });
}

export async function installRequestWaits(world: ActionWorld): Promise<RequestWaits> {
  // The one identity check of a call, and whether the memberships came with it (lib/data/cached.ts).
  let identity: { answered: Promise<void>; withMemberships: boolean } | null = null;
  // The membership read of its own that follows a check without them, once per call.
  let memberships: Promise<void> | null = null;
  const waits: RequestWaits = {
    rounds: [],
    orders: [],
    failing: new Set(),
    reset: () => {
      waits.rounds = [];
      waits.orders = [];
      waits.failing.clear();
      identity = null;
      memberships = null;
    },
  };

  const wait = countRounds((names) => waits.rounds.push(names));
  const lost = { data: null, error: { code: '08006', message: 'connection failure' }, count: null };
  const counted = (name: string, query: ReturnType<ReturnType<typeof createInMemoryAdmin>['from']>) => {
    const order = query.order.bind(query);
    query.order = (column, options) => {
      if (!options?.referencedTable)
        waits.orders.push({ table: name, column, ascending: options?.ascending ?? true });
      return order(column, options);
    };
    const read = query.then.bind(query);
    query.then = (onFulfilled, onRejected) =>
      wait(name)
        .then(() => {
          const nth = waits.rounds.flat().filter((asked) => asked === name).length;
          return waits.failing.has(name) || waits.failing.has(`${name}#${nth}`)
            ? lost
            : read((result) => structuredClone(result));
        })
        .then(onFulfilled, onRejected);
    return query;
  };
  mock.module('@/lib/supabase/admin', () => ({
    createSupabaseAdminClient: () => {
      const admin = createInMemoryAdmin(world.tables);
      return {
        from: (table: string) => counted(table, admin.from(table)),
        rpc: (name: string, args: Row = {}) => {
          if (name === 'list_planning_occurrences_in_period')
            return counted(`rpc/${name}`, admin.visitsInPeriod(args));
          const answer = wait(`rpc/${name}`).then(() => {
            if (waits.failing.has(`rpc/${name}`)) return lost;
            world.rpcCalls.push({ name, args });
            return world.rpc({ name, args });
          });
          // A set-returning function read in pages answers its rows as one page.
          return Object.assign(answer, { order: () => ({ range: () => answer }) });
        },
      };
    },
  }));

  const cached = await import('@/lib/data/cached');
  const { getAuthenticatedUser, getUserWithMemberships, getCachedMemberships } = cached;
  const checkIdentity = (withMemberships: boolean): Promise<void> =>
    (identity ??= { answered: wait('identity'), withMemberships }).answered;
  mock.module('@/lib/data/cached', () => ({
    ...cached,
    getAuthenticatedUser: async () => {
      await checkIdentity(false);
      return getAuthenticatedUser();
    },
    getUserWithMemberships: async () => {
      await checkIdentity(true);
      return getUserWithMemberships();
    },
    getCachedMemberships: async (userId: string) => {
      if (!identity?.withMemberships) await (memberships ??= wait('memberships'));
      return getCachedMemberships(userId);
    },
    getCachedOrganizationCalendar: async () => {
      await wait('organization_calendar');
      if (waits.failing.has('organization_calendar')) throw new Error('organization_calendar_read_failed');
      return EMPTY_HOLIDAY_CALENDAR;
    },
  }));
  return waits;
}
