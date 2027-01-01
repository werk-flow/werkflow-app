import type { StoredTimeEvent } from '@werkflow/domain/time-outbox-record';
import { storedTimeEventSchema } from '@werkflow/domain/time-outbox-schema';
import { z } from '@werkflow/contracts/zod';
import type { Database } from '@/store/device-store';

/** The server's stop of one time event, while the database cannot take it: ids and the verdict, never a time. */
export const timeStopSchema = z.object({
  userId: z.string(),
  organizationId: z.string(),
  timeEventId: z.string(),
  outcome: z.enum(['rejected', 'conflict']),
  code: z.string(),
});
export type TimeStop = z.infer<typeof timeStopSchema>;
/** `known`: whether the phone could read every stop that waits. If not, any event may be a stopped one. */
export type WaitingStops = { readonly stops: readonly TimeStop[]; readonly known: boolean };

/** The stored text as `schema` reads it, or null: a newer app version may have written it. */
export function readRecord<T>(schema: z.ZodType<T>, text: string): T | null {
  try {
    return schema.safeParse(JSON.parse(text)).data ?? null;
  } catch {
    return null;
  }
}

/** The event with its waiting stop, unless a verdict is stored already. */
export function withStop(event: StoredTimeEvent, stops: readonly TimeStop[]): StoredTimeEvent {
  const stop = stops.find(
    ({ timeEventId, userId, organizationId }) =>
      timeEventId === event.operationId && userId === event.userId && organizationId === event.organizationId,
  );
  return stop && !event.verdict ? { ...event, verdict: { outcome: stop.outcome, code: stop.code } } : event;
}

/** Stores the stop with its event. False while this app version cannot read that event; a deleted one needs no stop. */
export async function stopTimeEvent(database: Database, stop: TimeStop): Promise<boolean> {
  const key = [stop.timeEventId, stop.userId, stop.organizationId];
  const where = 'WHERE operation_id = ? AND user_id = ? AND organization_id = ?';
  const row = z
    .object({ record: z.string() })
    .nullable()
    .parse(await database.first(`SELECT record FROM time_events ${where}`, key));
  if (!row) return true;
  const event = readRecord(storedTimeEventSchema, row.record);
  if (!event) return false;
  const stopped = withStop(event, [stop]);
  if (stopped !== event)
    await database.run(`UPDATE time_events SET record = ? ${where}`, [JSON.stringify(stopped), ...key]);
  return true;
}
