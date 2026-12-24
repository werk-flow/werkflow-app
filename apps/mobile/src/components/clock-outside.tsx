import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { useRouter } from 'expo-router';
import { chainLabel, chainStatus, MARKER_LABELS } from '@/clock-messages';
import { needsReview } from '@/clock/clock';
import { withJobNames } from '@/clock/job-names';
import { ClockNotices, ClockReview } from '@/components/clock-parts';
import { confirmEnd, tell } from '@/components/questions';
import { StatusPill } from '@/components/ui/status-pill';
import { CHAIN_PILLS, UnsentTimePanel } from '@/components/unsent-time-panel';
import { END_FAILED, endQuestion } from '@/heute-messages';
import { actOnClock, endTime, useClock, useDay, useUnsentTime } from '@/session/phone-session';

// The clock on a screen, outside its sheet (src/app/uhr.tsx): „Heute“ and an Einsatz show and do the same.

type Settle = <Answer>(tap: Promise<Answer>) => Promise<Answer>;

/** The shown clock with its jobs named, and what a tap on it does; `act(null)` ends the time, after a question. */
export function useClockOutside(): {
  clock: LiveClockState | null;
  act: (selection: TimeActivitySelection | null) => Promise<void>;
  settle: Settle;
} {
  const router = useRouter();
  const { shown } = useClock();
  const { day } = useDay();
  const clock = shown.state && withJobNames(shown.state, day);
  /** Behind a stopped time a tap waits. The sheet says so, and it would stay open for the same tap. */
  const settle: Settle = async (tap) => {
    const stopped = shown.device?.status === 'stopped';
    const answer = await tap;
    if (stopped) router.navigate('/uhr');
    return answer;
  };
  const act = async (selection: TimeActivitySelection | null): Promise<void> => {
    if (selection) return void (await settle(actOnClock(selection)));
    if (!clock || !(await confirmEnd(endQuestion(clock, new Date())))) return;
    if ((await settle(endTime())) === 'refused') tell(END_FAILED);
  };
  return { clock, act, settle };
}

/** Why the shown time is not the server's answer yet, in a word: the marker of the sheet, or its panel's pill. */
export function ClockMarker() {
  const { device, marker } = useClock().shown;
  if (device?.status === 'stopped')
    return <StatusPill state={CHAIN_PILLS[chainStatus(device)]} label={chainLabel(device, false)} />;
  return marker && <StatusPill state={marker} label={MARKER_LABELS[marker]} />;
}

/** What is wrong with the clock, each with its step. */
export function ClockTrouble({ clock, settle }: { clock: LiveClockState | null; settle: Settle }) {
  const holdsUnsent = useUnsentTime().view !== null;
  return (
    <>
      <ClockNotices settle={settle}>
        {/* The unsent times themselves are on the sheet. That the store cannot name them belongs here too. */}
        {!holdsUnsent && <UnsentTimePanel />}
      </ClockNotices>
      {clock && needsReview(clock) && <ClockReview />}
    </>
  );
}
