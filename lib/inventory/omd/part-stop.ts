import type { ActionResult } from '@/lib/action-result';
import type { OmdStop } from '../omd-schemas';
import type { OmdFailureCode } from './product';

/** Parallel OMD calls of one part, per organization and wholesaler. */
const PART_CONCURRENCY = 4;

/** Timeouts in a row after which a refresh stops instead of waiting on every article. */
export const TIMEOUTS_TO_STOP = 3;

/**
 * The stop one answer of a refresh causes, and the timeout streak it hands on.
 * The streak runs across parts, so three timeouts in a row stop the refresh even
 * when a part boundary falls between them. A refused login or a brake stops it at once.
 */
function stopAfterAnswer(
  code: OmdFailureCode | null,
  timeoutsInARow: number,
): { timeoutsInARow: number; stop: OmdStop | null } {
  if (code === 'access_denied' || code === 'throttled') return { timeoutsInARow, stop: code };
  const streak = code === 'timeout' ? timeoutsInARow + 1 : 0;
  return { timeoutsInARow: streak, stop: streak >= TIMEOUTS_TO_STOP ? 'timeout' : null };
}

type Answer = ActionResult<object, OmdFailureCode>;

/**
 * Asks for one part's article numbers in parallel groups, counting the timeout
 * streak on from the previous part's `timeoutsBefore`. A refused login, a brake
 * or the third timeout in a row ends the part after its group, and no later
 * group is asked. Every answer of an asked group stays, a refused one too.
 */
export async function fetchInGroups<A extends Answer>(
  numbers: readonly string[],
  timeoutsBefore: number,
  ask: (articleNumber: string) => Promise<A>,
): Promise<{
  answers: { articleNumber: string; answer: A }[];
  stopped: OmdStop | null;
  timeoutsInARow: number;
}> {
  const answers: { articleNumber: string; answer: A }[] = [];
  let timeoutsInARow = timeoutsBefore;
  for (let start = 0; start < numbers.length; start += PART_CONCURRENCY) {
    const group = numbers.slice(start, start + PART_CONCURRENCY);
    const fetched = await Promise.all(
      group.map(async (articleNumber) => ({ articleNumber, answer: await ask(articleNumber) })),
    );
    let stopped: OmdStop | null = null;
    for (const entry of fetched) {
      const verdict = stopAfterAnswer(entry.answer.success ? null : entry.answer.error, timeoutsInARow);
      timeoutsInARow = verdict.timeoutsInARow;
      // A refused login outranks a brake or a timeout in the same group: nothing may be staged after it.
      stopped =
        stopped === 'access_denied'
          ? stopped
          : verdict.stop === 'access_denied'
            ? verdict.stop
            : (stopped ?? verdict.stop);
      answers.push(entry);
    }
    if (stopped) return { answers, stopped, timeoutsInARow };
  }
  return { answers, stopped: null, timeoutsInARow };
}
