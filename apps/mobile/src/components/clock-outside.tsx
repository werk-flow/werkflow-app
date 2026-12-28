import { useEffect } from 'react';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { useRouter } from 'expo-router';
import { MARKER_LABELS } from '@/clock-messages';
import { needsReview } from '@/clock/clock';
import { withJobNames } from '@/clock/job-names';
import { ClockNotices, ClockReview } from '@/components/clock-parts';
import { forWorker } from '@/components/worker-feedback';
import { confirmEnd, tell } from '@/components/questions';
import { StatusPill } from '@/components/ui/status-pill';
import { ChainPill } from '@/components/unsent-time-panel';
import { endFailed, endQuestion } from '@/heute-messages';
import {
  actOnClock,
  bindQuestion,
  isOutdated,
  prepareEnd,
  watchClock,
  useClock,
  useDay,
  useUnsentTime,
} from '@/session/phone-session';

// The clock on a screen, outside its sheet (src/app/uhr.tsx): „Heute“ and an Einsatz show and do the same.

type Settle = <Answer>(tap: Promise<Answer>) => Promise<Answer>;

/** The shown clock with its jobs named, and what a tap on it does; `act(null)` ends the time, after a question. */
export function useClockOutside(): {
  clock: LiveClockState | null;
  act: (selection: TimeActivitySelection | null) => Promise<void>;
  settle: Settle;
} {
  useEffect(watchClock, []);
  const router = useRouter();
  const { view } = useUnsentTime();
  const { shown } = useClock();
  const { day } = useDay();
  const clock = shown.state && withJobNames(shown.state, day);
  /** Behind a stopped time a tap waits. The sheet says so, and it would stay open for the same tap. */
  const settle: Settle = async (tap) => {
    const current = view?.status === 'stopped' ? bindQuestion() : null;
    const answer = await tap;
    if (current)
      forWorker(() => {
        if (current()) router.navigate('/uhr');
      });
    return answer;
  };
  const act = async (selection: TimeActivitySelection | null): Promise<void> => {
    if (selection) return void (await settle(actOnClock(selection)));
    if (!clock) return;
    const endTime = prepareEnd(clock);
    if (!(await confirmEnd(endQuestion(clock, new Date())))) return;
    if ((await settle(endTime())) === 'refused') tell(endFailed(isOutdated()));
  };
  return { clock, act, settle };
}

/** Why the shown time is not the server's answer yet, in a word: the marker of the sheet, or its panel's pill. */
export function ClockMarker() {
  const { shown } = useClock();
  const { view, change } = useUnsentTime();
  if (view) return <ChainPill view={view} change={change} outdated={false} />;
  return shown.marker && <StatusPill state={shown.marker} label={MARKER_LABELS[shown.marker]} />;
}

/** What is wrong with the clock, each with its step. */
export function ClockTrouble({ clock, settle }: { clock: LiveClockState | null; settle: Settle }) {
  return (
    <>
      <ClockNotices settle={settle} />
      {clock && needsReview(clock) && <ClockReview />}
    </>
  );
}
