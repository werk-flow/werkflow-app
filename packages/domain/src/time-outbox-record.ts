/** The version of the stored formats this code writes. */
export const STORED_RECORD_VERSION = 1;

/** Whose events these are. The server never sees it: only this device keeps one person's events from another's session. */
export type OutboxHolder = { userId: string; organizationId: string };

/** One person's unsent time events in an organization, in the order they are sent, and their clock. */
export type TimeOutbox = { clock: StoredClock | null; events: StoredTimeEvent[] };

/** The `TODAY_HOLDER_KEY` value of a person and organization. */
export function todayHolderKey(holder: { userId: string; organizationId: string }): string {
  return `${holder.userId}:${holder.organizationId}`;
}
