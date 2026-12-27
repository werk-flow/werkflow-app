import { isPastUnsentLimit } from '@werkflow/domain/draft-limits';
import { readForm } from '@/reports/report-send';
import { z } from '@werkflow/contracts/zod';
import type { OutboxStore } from '@/outbox/outbox-store';
import type { Owner } from '@/store/day-store';
import type { DeviceStore } from '@/store/device-store';

/** Every kind of work the phone holds until a server has it, in the order a question names them. */
const KINDS = ['time', 'reports', 'photos'] as const;
export type WorkKind = (typeof KINDS)[number];

/** The rows of each kind that no server has, and which of them a send can still take along. */
const PLACES: Record<WorkKind, { from: string; sendable: string }> = {
  time: { from: 'time_events WHERE TRUE', sendable: 'TRUE' },
  reports: { from: 'reports WHERE TRUE', sendable: "state IN ('ready','sent')" },
  // A photo goes with its report.
  photos: { from: "photos WHERE state <> 'registered'", sendable: 'FALSE' },
};
const placeOfEach = (query: (kind: WorkKind, place: (typeof PLACES)[WorkKind]) => string): string =>
  KINDS.map((kind) => query(kind, PLACES[kind])).join(' UNION ALL ');

const kindSchema = z.enum(KINDS);
const candidateReports = z.array(
  z.object({ since: z.string(), form: z.string(), stopped: z.number(), siblings: z.number() }),
);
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
       count(*) FILTER (WHERE (?2 = '' OR organization_id = ?2) AND ${sendable}) AS sendable
     FROM ${from} AND user_id = ?1`,
);
const HELD = placeOfEach((kind, { from }) => `SELECT '${kind}' AS kind WHERE EXISTS (SELECT 1 FROM ${from})`);

/** What waits on this phone, of every kind in one shape. A new kind of work gets its place here. */
export function createUnsentWork(device: DeviceStore, time: Pick<OutboxStore, 'isStopped' | 'subscribe'>) {
  const held = (): Promise<WorkKind[]> =>
    device.use(async (database) =>
      z
        .array(z.object({ kind: kindSchema }))
        .parse(await database.all(HELD, []))
        .map(({ kind }) => kind),
    );
  return {
    /** What `owner` has unsent, only the kinds of which something waits. */
    async count(owner: Owner): Promise<UnsentCount[]> {
      const [rows, timeStopped] = await Promise.all([
        device.useReports(async (database) => {
          const values = [owner.userId, owner.organizationId];
          const counts = z.array(countSchema).parse(await database.all(COUNT, values));
          const reports = counts.find(({ kind }) => kind === 'reports');
          if (reports?.sendable) {
            // A sealed operation may now need its author. Its stored state alone cannot tell.
            const candidates = candidateReports.parse(
              await database.all(
                `SELECT since, form,
                  EXISTS(SELECT 1 FROM photos WHERE photos.report_id=reports.report_id AND photos.state='stopped') AS stopped,
                  (SELECT count(*) FROM photos WHERE photos.report_id=reports.report_id AND photos.state IN ('saved','uploading','uploaded')) AS siblings
                FROM reports WHERE user_id = ?1 AND (?2 = '' OR organization_id = ?2)
               AND ${PLACES.reports.sendable}`,
                values,
              ),
            );
            const photos = counts.find(({ kind }) => kind === 'photos');
            reports.sendable = 0;
            for (const { since, form, stopped, siblings } of candidates) {
              if (isPastUnsentLimit({ updatedAt: since }) || !readForm(form)) continue;
              if (!stopped) reports.sendable++;
              else if (photos) photos.sendable += siblings;
            }
          }
          return counts;
        }),
        time.isStopped(owner.userId, owner.organizationId),
      ]);
      // The time events are one chain: behind a first one that stopped, none goes.
      return rows
        .filter(({ here, elsewhere }) => here + elsewhere > 0)
        .map((count) => (count.kind === 'time' && timeStopped ? { ...count, sendable: 0 } : count));
    },
    held,
    /** A picker can still finish after sign-out or while the update screen is showing. */
    watch(subscribe: (look: () => void) => () => void, show: (kinds: WorkKind[] | null) => void) {
      let active = true;
      const retry = async () => {
        const kinds = await held().catch(() => null);
        if (active) show(kinds);
      };
      const unsubscribe = subscribe(retry);
      const stopTime = time.subscribe(retry);
      void retry();
      return {
        retry,
        end: () => {
          active = false;
          unsubscribe();
          stopTime();
        },
      };
    },
  };
}

export type UnsentWork = ReturnType<typeof createUnsentWork>;
