import type { LiveClockState } from '@werkflow/domain/clock-state';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { chainPill, CLOCK_LOADING, MARKER_LABELS } from '@/clock-messages';
import { needsReview } from '@/clock/clock';
import { withJobNames } from '@/clock/job-names';
import { CLOCK_SYMBOLS, ClockNotices, ClockReview } from '@/components/clock-parts';
import { confirmEnd, tell } from '@/components/questions';
import { ButtonRow } from '@/components/ui/button';
import { Figure } from '@/components/ui/figure';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { CHAIN_PILLS } from '@/components/unsent-time-panel';
import { useNow } from '@/components/use-now';
import { activityLine, endFailed, endQuestion, jobLine, NO_TOTAL, TOTAL } from '@/heute-messages';
import { cardActions, cardFigure, type CardAction } from '@/heute/time-card';
import {
  actOnClock,
  isOutdated,
  prepareEnd,
  useClock,
  useDay,
  useUnsentTime,
  watchClock,
} from '@/session/phone-session';

/** Today's total, counting on each second while the time runs. */
function Total({ clock }: { clock: LiveClockState }) {
  const { spoken, ...figure } = cardFigure(clock, useNow(clock.isClockedIn ? 1000 : 60_000));
  return <Figure {...figure} spoken={`${TOTAL} ${spoken}`} />;
}

/** Why the shown time is not the server's answer yet, in a word: the marker of the sheet, or its panel's pill. */
function Marker() {
  const { shown } = useClock();
  const { view } = useUnsentTime();
  if (view) {
    const { state, label } = chainPill(view, shown, false);
    return <StatusPill state={CHAIN_PILLS[state]} label={label} />;
  }
  return shown.marker && <StatusPill state={shown.marker} label={MARKER_LABELS[shown.marker]} />;
}

/** What runs since when, today's total and what it counts for. Without a clock yet, the shape of it. */
function Running({ clock }: { clock: LiveClockState | null }) {
  const now = useNow(60_000);
  // A wrong clock counts a wrong total. What to do about it stands under the card.
  const counts = useClock().wrongClock === null;
  const dot = !clock?.isClockedIn
    ? 'bg-sidebar-muted-foreground'
    : clock.isOnBreak
      ? 'bg-warning-line'
      : 'bg-ongoing-line';
  const job = clock && jobLine(clock);
  return (
    <View>
      <View style={styles.activity}>
        <View className={`rounded-full ${dot}`} style={styles.dot} />
        <View style={styles.words}>
          <Text size="button" weight="semibold" tone="barCurrent">
            {clock ? activityLine(clock, now) : CLOCK_LOADING}
          </Text>
        </View>
      </View>
      {clock && counts ? (
        <Total clock={clock} />
      ) : (
        <Figure time={NO_TOTAL} seconds="" spoken={`${TOTAL} ${NO_TOTAL}`} />
      )}
      <View style={styles.total}>
        <Text size="button" tone="bar">
          {TOTAL}
        </Text>
        <Marker />
      </View>
      {job && (
        <Text size="button" tone="bar">
          {job}
        </Text>
      )}
    </View>
  );
}

/**
 * The person's clock on „Heute“: the same state, rules and steps as the sheet's (src/app/uhr.tsx), and
 * the likeliest two of them. The rest is one tap away on the raised clock.
 */
export function TimeCard() {
  const router = useRouter();
  const { shown, ready, failed } = useClock();
  const { day } = useDay();
  const { view } = useUnsentTime();
  useEffect(watchClock, []);
  const clock = shown.state && withJobNames(shown.state, day);

  /** Behind a stopped time a tap waits. The sheet says so, and it would stay open for the same tap. */
  const settle = async <Answer,>(tap: Promise<Answer>): Promise<Answer> => {
    const stopped = view?.status === 'stopped';
    const answer = await tap;
    if (stopped) router.navigate('/uhr');
    return answer;
  };
  const start = async (action: CardAction): Promise<void> => {
    if (action.kind === 'transition') return void (await settle(actOnClock(action.selection)));
    if (!clock) return;
    const endTime = prepareEnd(clock);
    if (!(await confirmEnd(endQuestion(clock, new Date())))) return;
    if ((await settle(endTime())) === 'refused') tell(endFailed(isOutdated()));
  };
  const actions = clock ? cardActions(clock) : [];

  return (
    <View style={styles.part}>
      {(clock || !failed) && (
        <View testID="time-card" className="rounded-lg bg-sidebar" style={styles.card}>
          <Running clock={clock} />
          {!clock && <View className="rounded-md bg-sidebar-accent opacity-50" style={styles.waiting} />}
          {actions.length > 0 && (
            <ButtonRow
              buttons={actions.map((action, index) => ({
                label: action.label,
                symbol: CLOCK_SYMBOLS[action.icon],
                // Only a start is the screen's main action.
                variant: index === 0 && !clock?.isClockedIn ? 'primary' : 'rail',
                busy: !ready,
                onPress: () => void start(action),
              }))}
            />
          )}
        </View>
      )}
      <ClockNotices settle={settle} />
      {clock && needsReview(clock) && <ClockReview />}
    </View>
  );
}

const styles = StyleSheet.create({
  part: { gap: 12 },
  card: { gap: 14, paddingHorizontal: 16, paddingVertical: 14 },
  activity: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 10, height: 10 },
  words: { flex: 1 },
  // As high as the pill, so that nothing moves when it comes and goes.
  total: {
    minHeight: 24,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 8,
  },
  waiting: { minHeight: 48 },
});
