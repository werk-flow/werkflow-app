import { REALTIME_DEBOUNCE_MS, REALTIME_MAX_DEFER_MS } from '@/lib/realtime/events';
import { createSaveEchoes, type SaveEcho } from '@/lib/realtime/save-echoes';
import { createTrailingScheduler } from '@/lib/realtime/scheduler';

export type WindowReadOutcome = 'committed' | 'failed' | 'superseded' | 'held';

/** Async ownership belongs to one caller scope, including its pending waiters. */
export class CalendarMutationOwnership {
  active = true;
  count = 0;
  waiting: Array<(outcome: WindowReadOutcome) => void> = [];
  // The settlement read waits for the shared debounce and its maximum deferral.
  scheduled: (() => void) | null = null;
  /** The echoes of this scope's saves that their settlement read covers (lib/realtime/save-echoes.ts). */
  readonly echoes = createSaveEchoes();
  readonly settlementRead = createTrailingScheduler({
    delayMs: REALTIME_DEBOUNCE_MS,
    maxWaitMs: REALTIME_MAX_DEFER_MS,
    run: () => {
      const callback = this.scheduled;
      this.scheduled = null;
      callback?.();
    },
  });

  constructor(readonly scopeKey: string) {}
  /** Names the echo of a save that succeeded while it held ownership; its settlement read covers it. */
  readonly coverSaveEcho = (echo: SaveEcho): void => {
    if (this.active && this.count > 0) this.echoes.expect(echo);
  };
  begin(): void {
    this.count += 1;
    this.cancelTimer();
  }
  settle(): void {
    this.count = Math.max(0, this.count - 1);
  }
  cancelTimer(): void {
    this.settlementRead.cancel();
    this.scheduled = null;
  }
  schedule(callback: () => void): void {
    this.scheduled = callback;
    this.settlementRead.schedule();
  }
  activate(): void {
    this.active = true;
  }
  dispose(): void {
    this.active = false;
    this.cancelTimer();
    for (const resolve of this.waiting.splice(0)) resolve('superseded');
  }
}
