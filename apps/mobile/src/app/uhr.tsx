import type { FieldSyncTodayAssignment } from '@werkflow/contracts/today';
import {
  clockJobLabel,
  deriveClockActions,
  isSameActivitySelection,
  selectionForPickedJob,
  type ClockAction,
  type ClockPickerMode,
} from '@werkflow/copy/clock-actions';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  CLOCK_LOADING,
  clockHeading,
  MARKER_LABELS,
  pickerHeading,
  pillOf,
  WITHOUT_JOB,
} from '@/clock-messages';
import { needsReview } from '@/clock/clock';
import { jobInfoOf, withJobNames } from '@/clock/job-names';
import { CLOCK_SYMBOLS, ClockNotices, ClockReview } from '@/components/clock-parts';
import { ListAction } from '@/components/ui/button';
import { ChoiceRow } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { UnsentTimePanel } from '@/components/unsent-time-panel';
import {
  actOnClock,
  refreshClock,
  useClock,
  useDay,
  useUnsentTime,
  watchClock,
} from '@/session/phone-session';

/** What a tap records: an activity, or null for the end. */
type Act = (selection: TimeActivitySelection | null) => void;

/**
 * The next actions of the web's clock, in its order. A job is one of today's visits, so without a visit
 * no action asks for one. The rarer activities are on the web (werk-flow/werkflow-planning#702).
 */
function Actions({
  clock,
  hasVisits,
  busy,
  act,
  pick,
}: {
  clock: LiveClockState;
  hasVisits: boolean;
  busy: boolean;
  act: Act;
  pick: (mode: ClockPickerMode) => void;
}) {
  const offered = deriveClockActions(clock).filter(
    ({ kind }) => kind !== 'more' && (kind !== 'picker' || hasVisits),
  );
  const start = (action: ClockAction): void => {
    if (action.kind === 'picker') pick(action.pickerMode);
    else if (action.kind === 'transition') act(action.selection);
    else if (action.kind === 'end') act(null);
  };
  return (
    <View style={styles.actions}>
      {offered.map((action, index) => (
        <ListAction
          key={action.id}
          label={action.label}
          symbol={CLOCK_SYMBOLS[action.icon]}
          main={index === 0}
          busy={busy}
          onPress={() => start(action)}
        />
      ))}
    </View>
  );
}

/** Today's jobs, and none. A tap on what already runs records nothing. */
function Jobs({
  clock,
  visits,
  busy,
  act,
  close,
}: {
  clock: LiveClockState;
  visits: readonly FieldSyncTodayAssignment[];
  busy: boolean;
  act: Act;
  close: () => void;
}) {
  const choices = [
    { jobId: null, label: WITHOUT_JOB },
    ...visits.map((visit) => ({ jobId: visit.jobId, label: clockJobLabel(jobInfoOf(visit)) })),
  ];
  return (
    <View>
      {choices.map(({ jobId, label }) => {
        const selection = selectionForPickedJob(clock, jobId);
        const runs = isSameActivitySelection(selection, clock.currentActivity);
        return (
          <ChoiceRow
            key={jobId}
            label={label}
            selected={runs}
            busy={busy}
            onPress={() => (runs ? close() : act(selection))}
          />
        );
      })}
    </View>
  );
}

/** The clock over the open screen: what runs, what the phone still holds, and the next actions. */
export default function ClockSheet() {
  const navigation = useNavigation();
  const { shown, ready, failed } = useClock();
  const { day } = useDay();
  const { view } = useUnsentTime();
  const [mode, setMode] = useState<ClockPickerMode | null>(null);
  useEffect(() => {
    void refreshClock();
    return watchClock();
  }, []);

  const clock = shown.state && withJobNames(shown.state, day);
  const visits = day?.assignments ?? [];
  const pill = pillOf(shown, view);
  /** The sheet may be closed already, by hand or by a first tap. A second way back would leave the screen under it. */
  const close = (): void => {
    if (navigation.isFocused()) navigation.goBack();
  };
  /** A tap that is on the phone closes the clock. Behind a stop it stays open and shows the tap wait there. */
  const settle = async (saved: Promise<boolean>): Promise<void> => {
    const stopped = view?.status === 'stopped';
    const isSaved = await saved;
    setMode(null);
    if (isSaved && !stopped) close();
  };
  const act: Act = (selection) => void settle(actOnClock(selection));
  const picking = clock && !needsReview(clock) && mode;
  const { title, description } = picking ? pickerHeading[picking] : clockHeading(clock);

  return (
    <Sheet
      testID="screen-uhr"
      title={title}
      description={description}
      onBack={picking ? () => setMode(null) : undefined}
      onClose={close}
    >
      {picking ? (
        <Jobs clock={clock} visits={visits} busy={!ready} act={act} close={() => setMode(null)} />
      ) : (
        <>
          {pill && (
            <View style={styles.marker}>
              <StatusPill state={pill === 'sending' ? 'sending' : 'offline'} label={MARKER_LABELS[pill]} />
            </View>
          )}
          <ClockNotices settle={settle}>
            <UnsentTimePanel />
          </ClockNotices>
          {!clock && !failed && <Text tone="quiet">{CLOCK_LOADING}</Text>}
          {clock && needsReview(clock) && <ClockReview />}
          {clock && !needsReview(clock) && (
            <Actions clock={clock} hasVisits={visits.length > 0} busy={!ready} act={act} pick={setMode} />
          )}
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  actions: { gap: 8 },
  marker: { flexDirection: 'row' },
});
