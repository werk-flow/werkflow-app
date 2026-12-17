/**
 * Compute elapsed milliseconds for a live session.
 * Client and server clocks can drift slightly, so never return a negative duration.
 */
export function getNonNegativeElapsedMs(clockInTime: string | null, nowMs: number = Date.now()): number {
  if (!clockInTime) return 0;

  const startMs = new Date(clockInTime).getTime();
  if (Number.isNaN(startMs)) return 0;

  return Math.max(0, nowMs - startMs);
}

/**
 * Recorded minutes plus the minutes a still-running status has added since
 * `runningSince` (null when nothing runs): the live counters of the clock,
 * the member list and the dashboard.
 */
export function liveMinutes(
  baseMinutes: number,
  runningSince: string | null,
  nowMs: number = Date.now(),
): number {
  return baseMinutes + getNonNegativeElapsedMs(runningSince, nowMs) / 60_000;
}
