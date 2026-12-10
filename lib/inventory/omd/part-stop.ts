import type { OmdStop } from '../omd-schemas';
import type { OmdFailureCode } from './product';

/** Timeouts in a row after which a refresh stops instead of waiting on every article. */
export const TIMEOUTS_TO_STOP = 3;

/**
 * The stop one answer of a refresh causes, and the timeout streak it hands on.
 * The streak runs across parts, so three timeouts in a row stop the refresh even
 * when a part boundary falls between them. A refused login or a brake stops it at once.
 */
export function stopAfterAnswer(
  code: OmdFailureCode | null,
  timeoutsInARow: number,
): { timeoutsInARow: number; stop: OmdStop | null } {
  if (code === 'access_denied' || code === 'throttled') return { timeoutsInARow, stop: code };
  const streak = code === 'timeout' ? timeoutsInARow + 1 : 0;
  return { timeoutsInARow: streak, stop: streak >= TIMEOUTS_TO_STOP ? 'timeout' : null };
}
