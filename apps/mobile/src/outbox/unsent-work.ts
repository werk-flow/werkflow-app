import { z } from '@werkflow/contracts/zod';
import type { OutboxStore } from '@/outbox/outbox-store';
import type { Owner } from '@/store/day-store';
import type { DeviceStore } from '@/store/device-store';
import { stopBefore, type OutcomeStore } from '@/visit-outcome/outcome-store';

/** Every kind of work the phone holds until a server has it, in the order a question names them. */
const KINDS = ['time', 'reports', 'photos', 'material', 'outcomes'] as const;
export type WorkKind = (typeof KINDS)[number];

/** The rows of each kind that no server has, and which of them a send can still take along. */
const PLACES: Record<WorkKind, { from: string; sendable: string }> = {
  time: { from: 'time_events WHERE TRUE', sendable: 'TRUE' },
  // One that is still being written goes only once its person saves it.
  reports: { from: 'reports WHERE TRUE', sendable: "state IN ('ready', 'sent')" },
  // A photo goes with its report.
  photos: { from: "photos WHERE state <> 'registered'", sendable: 'FALSE' },
  // One that stands on a refused take waits with it for its person.
  material: { from: "material_bookings WHERE state <> 'recorded'", sendable: "state = 'waiting'" },
  // Which of them can go depends on what stands before them, so `count` looks at each.
  outcomes: { from: 'visit_outcomes WHERE TRUE', sendable: 'FALSE' },
};
const placeOfEach = (query: (kind: WorkKind, place: (typeof PLACES)[WorkKind]) => string): string =>
  KINDS.map((kind) => query(kind, PLACES[kind])).join(' UNION ALL ');

const kindSchema = z.enum(KINDS);
const countSchema = z.object({
  kind: kindSchema,
  /** In the organization the person is in, and in their others. */
  here: z.number(),
  elsewhere: z.number(),
  /** Of `here`, those a send can still take along. */
  sendable: z.number(),
});
export type UnsentCount = z.infer<typeof countSchema>;

const COUNT = placeOfEach(
  (kind, { from, sendable }) =>
    `SELECT '${kind}' AS kind, count(*) FILTER (WHERE organization_id = ?2) AS here,
       count(*) FILTER (WHERE organization_id <> ?2) AS elsewhere,
       count(*) FILTER (WHERE organization_id = ?2 AND ${sendable}) AS sendable
     FROM ${from} AND user_id = ?1`,
);
const HELD = placeOfEach((kind, { from }) => `SELECT '${kind}' AS kind WHERE EXISTS (SELECT 1 FROM ${from})`);

/** What waits on this phone, of every kind in one shape. A new kind of work gets its place here. */
export function createUnsentWork(
  device: DeviceStore,
  time: Pick<OutboxStore, 'read'>,
  outcomes: Pick<OutcomeStore, 'read'>,
) {
  return {
    /** What `owner` has unsent, only the kinds of which something waits. */
    async count(owner: Owner): Promise<UnsentCount[]> {
      const [rows, { next }, visits] = await Promise.all([
        device.use((database) => database.all(COUNT, [owner.userId, owner.organizationId])),
        time.read(owner),
        outcomes.read(owner),
      ]);
      // The time events are one chain: behind a first one that stopped, none goes.
      const timeStopped = !next || next.verdict !== null;
      const outcomesToSend = visits.filter(
        (visit) =>
          visit.state === 'sent' ||
          (visit.state === 'saved' && visit.report && !stopBefore(visit, timeStopped)),
      ).length;
      return z
        .array(countSchema)
        .parse(rows)
        .filter(({ here, elsewhere }) => here + elsewhere > 0)
        .map((count) => {
          if (count.kind === 'outcomes') return { ...count, sendable: outcomesToSend };
          return count.kind === 'time' && timeStopped ? { ...count, sendable: 0 } : count;
        });
    },
    /** The kinds of which something waits, of anybody. It names nobody: the phone may be shared. */
    held: (): Promise<WorkKind[]> =>
      device.use(async (database) =>
        z
          .array(z.object({ kind: kindSchema }))
          .parse(await database.all(HELD, []))
          .map(({ kind }) => kind),
      ),
  };
}

export type UnsentWork = ReturnType<typeof createUnsentWork>;
