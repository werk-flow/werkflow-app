import { MATERIAL_BOOKING_KIND } from '@werkflow/contracts/operations';
import type { MaterialBookingPayload } from '@werkflow/contracts/material';
import { z } from '@werkflow/contracts/zod';
import { noAccessTimeOver } from '@werkflow/domain/draft-limits';
import { addOperation, type OperationAnswer } from '@/operations/operation-store';
import { NO_ACCESS, refuseBooking } from '@/store/refusals';
import type { Owner } from '@/store/day-store';
import { inTransaction, type Database, type DeviceStore } from '@/store/device-store';

const bookingSchema = z.object({
  jobId: z.string(),
  /** What the notice of a refusal calls the job. */
  jobLabel: z.string(),
  action: z.enum(['take', 'use', 'return']),
  /** The line does not exist before this take: the phone made its id. */
  newLine: z.boolean(),
  itemId: z.string(),
  name: z.string(),
  unit: z.string(),
  quantity: z.number(),
  /** The Lager of a take or a return; null for a use. */
  location: z.object({ id: z.string(), name: z.string() }).nullable(),
  note: z.string().nullable(),
  capturedAt: z.string(),
});

/**
 * Where a booking stands:
 * - `held`: it stands on a take the server has not accepted, so it is not in the box yet.
 * - `waiting`: it lies in the box.
 * - `recorded`: the server has it, and the job's pack was not read since.
 * - `refused`: it needs its person. `reason` is the server's code. With `lost_at` its person lost the
 *   organization: it is never sent, and goes from the phone after its time.
 */
type BookingState = 'held' | 'waiting' | 'recorded' | 'refused';

export type NewBooking = z.output<typeof bookingSchema> & { operationId: string; lineId: string };
export type StoredBooking = NewBooking & { state: string; reason: string | null };
type PlacedBooking = StoredBooking & { position: number };

const COLUMNS = 'SELECT position, operation_id, line_id, booking, state, reason FROM material_bookings';
const OWN = 'user_id = ? AND organization_id = ?';
const rowsSchema = z.array(
  z
    .object({
      position: z.number(),
      operation_id: z.string(),
      line_id: z.string(),
      booking: z.string(),
      state: z.string(),
      reason: z.string().nullable(),
    })
    .transform(
      ({ position, operation_id: operationId, line_id: lineId, booking, state, reason }): PlacedBooking => ({
        ...bookingSchema.parse(JSON.parse(booking)),
        position,
        operationId,
        lineId,
        state,
        reason,
      }),
    ),
);

/**
 * Whether `booking` stands on `earlier`: a take on the same line the server has not accepted. A use and a
 * return need what it takes. Another take needs it only where it makes the line.
 */
const standsOn = (booking: PlacedBooking, earlier: PlacedBooking): boolean =>
  earlier.position < booking.position &&
  earlier.lineId === booking.lineId &&
  earlier.itemId === booking.itemId &&
  earlier.jobId === booking.jobId &&
  earlier.action === 'take' &&
  earlier.state !== 'recorded' &&
  (booking.action !== 'take' || earlier.newLine);

/** The payload as the contract has it. A Lager is missing only on a use, which names none. */
function payloadOf(booking: NewBooking): MaterialBookingPayload {
  const { action, jobId, lineId, itemId, newLine, quantity, location, note } = booking;
  if (action === 'use') return { action, lineId, itemId, quantity, note };
  if (!location) throw new Error('A take and a return name their Lager.');
  return action === 'take'
    ? { action, jobId, lineId, itemId, newLine, locationId: location.id, quantity, note }
    : { action, lineId, itemId, locationId: location.id, quantity, note };
}

const lostSchema = z.array(
  z.object({
    operation_id: z.string(),
    user_id: z.string(),
    organization_id: z.string(),
    lost_at: z.string(),
  }),
);

const recordOf = (booking: NewBooking): string => JSON.stringify(bookingSchema.parse(booking));

export const readBookings = async (
  database: Database,
  { userId, organizationId }: Owner,
): Promise<PlacedBooking[]> =>
  rowsSchema.parse(await database.all(`${COLUMNS} WHERE ${OWN} ORDER BY position`, [userId, organizationId]));

/** Only recorded bookings belong to the pack cache. Unsent work stays with its author and organization. */
export function createBookingStore(device: DeviceStore) {
  const move = (database: Database, operationId: string, state: BookingState): Promise<void> =>
    database.run('UPDATE material_bookings SET state = ?, reason = NULL WHERE operation_id = ?', [
      state,
      operationId,
    ]);
  const drop = (database: Database, operationId: string): Promise<void> =>
    database.run('DELETE FROM material_bookings WHERE operation_id = ?', [operationId]);

  /** Puts each held booking whose take the server has by now, or that is gone, into the box. */
  async function release(database: Database, owner: Owner): Promise<void> {
    const rows = await readBookings(database, owner);
    for (const booking of rows) {
      if (booking.state !== 'held' || rows.some((earlier) => standsOn(booking, earlier))) continue;
      await move(database, booking.operationId, 'waiting');
      await addOperation(database, owner, {
        operationId: booking.operationId,
        kind: MATERIAL_BOOKING_KIND,
        capturedAt: booking.capturedAt,
        payload: payloadOf(booking),
      });
    }
  }

  /**
   * Deletes a refused booking. With a take that would have made its line, everything that stands on it
   * goes too: the line will never exist. On a line of the job the rest goes out, and the server decides.
   */
  async function discard(database: Database, owner: Owner, operationId: string): Promise<void> {
    const rows = await readBookings(database, owner);
    const booking = rows.find((row) => row.operationId === operationId && row.state === 'refused');
    if (!booking) return;
    for (const row of rows)
      if (row === booking || (booking.newLine && standsOn(row, booking)))
        await drop(database, row.operationId);
    await release(database, owner);
  }

  /** Gives a refused booking its new content at its old place. What stands on it follows it to its line. */
  async function replace(database: Database, old: PlacedBooking, rows: PlacedBooking[], booking: NewBooking) {
    if (old.jobId !== booking.jobId || old.itemId !== booking.itemId || old.action !== booking.action)
      throw new Error('A replacement must book the same article and action on the same job.');
    for (const row of rows)
      if (row.state === 'held' && standsOn(row, old))
        await database.run('UPDATE material_bookings SET line_id = ? WHERE operation_id = ?', [
          booking.lineId,
          row.operationId,
        ]);
    await database.run(
      "UPDATE material_bookings SET operation_id = ?, line_id = ?, booking = ?, state = 'held', reason = NULL WHERE position = ?",
      [booking.operationId, booking.lineId, recordOf(booking), old.position],
    );
  }

  return {
    /** What `owner` booked on this phone and does not see in the server's quantities yet, in the order it was made. */
    read: (owner: Owner): Promise<StoredBooking[]> =>
      device.useAfterRefusals((database) => readBookings(database, owner)),
    /**
     * Keeps a booking, with its operation in the same step. The same one again changes nothing. `replaces`
     * names the refused booking it is made anew from.
     */
    save: (owner: Owner, booking: NewBooking, replaces: string | null): Promise<void> =>
      device.useAfterRefusals((database) =>
        inTransaction(database, async () => {
          const rows = await readBookings(database, owner);
          if (rows.some(({ operationId }) => operationId === booking.operationId)) return;
          const old = rows.find(
            ({ operationId, state, reason }) =>
              operationId === replaces && state === 'refused' && reason !== NO_ACCESS,
          );
          if (replaces !== null && !old) throw new Error('The refused booking has changed.');
          if (old) await replace(database, old, rows, booking);
          else
            await database.run(
              `INSERT INTO material_bookings (operation_id, user_id, organization_id, line_id, booking, state)
               VALUES (?, ?, ?, ?, ?, 'held')`,
              [booking.operationId, owner.userId, owner.organizationId, booking.lineId, recordOf(booking)],
            );
          await release(database, owner);
        }),
      ),
    remove: (owner: Owner, operationId: string): Promise<void> =>
      device.useAfterRefusals((database) =>
        inTransaction(database, () => discard(database, owner, operationId)),
      ),
    /** Deletes what a lost membership stopped once its time is over, whoever uses the phone. */
    forgetLost: (now: Date): Promise<boolean> =>
      device.useAfterRefusals(async (database) => {
        const rows = lostSchema.parse(
          await database.all(
            `SELECT operation_id, user_id, organization_id, lost_at FROM material_bookings
             WHERE state = 'refused' AND lost_at IS NOT NULL`,
            [],
          ),
        );
        const expired = rows.filter(({ lost_at: at }) =>
          noAccessTimeOver({ refusal: { kind: 'no_access', at } }, now),
        );
        await inTransaction(database, async () => {
          for (const { operation_id: id, user_id: userId, organization_id: organizationId } of expired)
            await discard(database, { userId, organizationId }, id);
        });
        return expired.length > 0;
      }),
    /** What the server's answer changes, inside the transaction that settles its operation. */
    answered: async (
      database: Database,
      owner: Owner,
      operationId: string,
      { means, code }: OperationAnswer,
    ): Promise<'keep' | 'drop'> => {
      if (means === 'waiting') return 'keep';
      if (means === 'refused') await refuseBooking(database, owner, operationId, code);
      else {
        await move(database, operationId, 'recorded');
        await release(database, owner);
      }
      return 'drop';
    },
  };
}

export type BookingStore = ReturnType<typeof createBookingStore>;
