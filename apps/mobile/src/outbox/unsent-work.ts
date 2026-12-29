import { isPastUnsentLimit } from '@werkflow/domain/draft-limits';
import { DECISION_SINCE, READY_DECISIONS } from '@/customer-decisions/delivery-store';
import { canSendReport } from '@/reports/report-send';
import { z } from '@werkflow/contracts/zod';
import { hasLostAccess, type OutboxStore, type UnsentCounts } from '@/outbox/outbox-store';
import type { Owner } from '@/store/day-store';
import type { DeviceStore } from '@/store/device-store';
import { stopBefore, createOutcomeStore } from '@/visit-outcome/outcome-store';

/** Every kind of work the phone holds until a server has it, in the order a question names them. */
const KINDS = ['time', 'reports', 'photos', 'decisions', 'material', 'outcomes'] as const;
export type WorkKind = (typeof KINDS)[number];

/** The rows of each kind that no server has, and which of them a send can still take along. */
const PLACES: Record<WorkKind, { id: string; from: string; sendable: string }> = {
  time: { id: 'operation_id', from: 'time_events WHERE TRUE', sendable: 'TRUE' },
  reports: { id: 'report_id', from: 'reports WHERE TRUE', sendable: "state IN ('ready','sent')" },
  // A photo goes with its report.
  photos: { id: 'document_id', from: "photos WHERE state <> 'registered'", sendable: 'FALSE' },
  // The signature never travels as an ordinary photo.
  decisions: { id: 'operation_id', from: 'customer_decisions WHERE TRUE', sendable: READY_DECISIONS },
  // One that stands on a refused take waits with it for its person.
  material: {
    id: 'operation_id',
    from: "material_bookings WHERE state <> 'recorded'",
    sendable: "state = 'waiting'",
  },
  // Which of them can go depends on what stands before them, so `count` looks at each.
  outcomes: { id: 'operation_id', from: "visit_outcomes WHERE state <> 'recorded'", sendable: 'FALSE' },
};
const placeOfEach = (query: (kind: WorkKind, place: (typeof PLACES)[WorkKind]) => string): string =>
  KINDS.map((kind) => query(kind, PLACES[kind])).join(' UNION ALL ');

const kindSchema = z.enum(KINDS);
const organizations = z.array(z.object({ organization_id: z.string() }));
const candidateReports = z.array(
  z.object({ since: z.string(), form: z.string(), stopped: z.number(), siblings: z.number() }),
);
const strings = z.string().transform((value) => z.array(z.string()).parse(JSON.parse(value)));
const countSchema = z.object({
  kind: kindSchema,
  ids: strings,
  /** In the organization the person is in, and in their others. */
  here: z.number(),
  otherOrganizations: strings,
  /** Of `here`, those a send can still take along. */
  sendable: z.number(),
});
type Waiting = Omit<z.infer<typeof countSchema>, 'otherOrganizations'> & UnsentCounts;
export type UnsentCount = Omit<Waiting, 'ids'>;

const COUNT = placeOfEach(
  (kind, { id, from, sendable }) =>
    `SELECT '${kind}' AS kind, json_group_array(${id}) AS ids,
       count(*) FILTER (WHERE ?2 = '' OR organization_id = ?2) AS here,
       json_group_array(organization_id) FILTER (WHERE ?2 <> '' AND organization_id <> ?2) AS otherOrganizations,
       count(*) FILTER (WHERE (?2 = '' OR organization_id = ?2) AND ${sendable}) AS sendable
     FROM ${from} AND user_id = ?1 AND (?3 = 'person' OR ?2 = '' OR organization_id = ?2)`,
);
const HELD = placeOfEach((kind, { from }) => `SELECT '${kind}' AS kind WHERE EXISTS (SELECT 1 FROM ${from})`);

/** What waits on this phone, of every kind in one shape. A new kind of work gets its place here. */
export function createUnsentWork(
  device: DeviceStore,
  time: Pick<OutboxStore, 'isStopped' | 'subscribe'>,
  outcomes = createOutcomeStore(device),
) {
  /** Before the first membership answer the question covers every organization of this person.
   * Each outcome still waits only for the time and work of its own organization. */
  async function sendableOutcomes(owner: Owner, timeStopped: boolean): Promise<number> {
    const { userId, organizationId } = owner;
    const ids = organizationId
      ? [organizationId]
      : await device.useAfterRefusals(async (database) =>
          organizations
            .parse(
              await database.all(
                `SELECT DISTINCT organization_id FROM ${PLACES.outcomes.from} AND user_id = ?`,
                [userId],
              ),
            )
            .map((row) => row.organization_id),
        );
    let sendable = 0;
    for (const id of ids) {
      const stopped = organizationId ? timeStopped : await time.isStopped(userId, id);
      const visits = await outcomes.read({ userId, organizationId: id });
      sendable += visits.filter(
        (visit) =>
          (visit.state === 'sent' || visit.state === 'saved') && visit.report && !stopBefore(visit, stopped),
      ).length;
    }
    return sendable;
  }
  const held = (): Promise<WorkKind[]> =>
    device.use(async (database) =>
      z
        .array(z.object({ kind: kindSchema }))
        .parse(await database.all(HELD, []))
        .map(({ kind }) => kind),
    );
  return {
    /** Only work covered by this question. Until the organization is known, all of it counts as here. */
    async count(
      owner: Owner,
      scope: 'person' | 'organization' = 'person',
      memberships?: readonly string[],
    ): Promise<Waiting[]> {
      const [rows, timeStopped] = await Promise.all([
        device.useAfterRefusals(async (database) => {
          const values = [owner.userId, owner.organizationId];
          const counts = z.array(countSchema).parse(await database.all(COUNT, [...values, scope]));
          const decisions = counts.find(({ kind }) => kind === 'decisions');
          if (decisions?.sendable) {
            const rows = z.array(z.object({ since: z.string() })).parse(
              await database.all(
                `SELECT ${DECISION_SINCE} AS since FROM customer_decisions WHERE user_id=?1 AND (?2='' OR organization_id=?2)
                AND ${PLACES.decisions.sendable}`,
                values,
              ),
            );
            decisions.sendable = rows.filter((row) => !isPastUnsentLimit({ updatedAt: row.since })).length;
          }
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
              if (!canSendReport({ since, form })) continue;
              if (!stopped) reports.sendable++;
              else if (photos) photos.sendable += siblings;
            }
          }
          return counts;
        }),
        time.isStopped(owner.userId, owner.organizationId || null),
      ]);
      const outcomesToSend = rows.some(({ kind, here }) => kind === 'outcomes' && here)
        ? await sendableOutcomes(owner, timeStopped)
        : 0;
      // The time events are one chain: behind a first one that stopped, none goes.
      return rows
        .filter(({ ids }) => ids.length > 0)
        .map(({ otherOrganizations, ...count }) => {
          if (count.kind === 'outcomes') count.sendable = outcomesToSend;
          if (count.kind === 'time' && timeStopped) count.sendable = 0;
          const lostAccess = otherOrganizations.filter((id) => hasLostAccess(id, memberships)).length;
          return {
            ...count,
            elsewhere: otherOrganizations.length - lostAccess,
            ...(lostAccess ? { lostAccess } : {}),
          };
        });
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
