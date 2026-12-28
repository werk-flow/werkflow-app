import { formatBerlin } from '@werkflow/copy/berlin-labels';
import { TIME_ACTIVITY_LABELS } from '@werkflow/copy/clock-actions';
import { randomUUID } from 'expo-crypto';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { AccessibilityInfo, Keyboard, StyleSheet, View } from 'react-native';
import { useCorrectionForm } from '@/components/own-time/correction-form';
import { Button } from '@/components/ui/button';
import { DayField } from '@/components/ui/day-field';
import { Screen } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import {
  CORRECTION_DAY,
  CORRECTION_FAILURES,
  CORRECTION_RELOAD,
  CORRECTION_NEEDS_SIGNAL,
  CORRECTION_NOTE,
  CORRECTION_REASON,
  CORRECTION_SEND,
  CORRECTION_TIME,
  recordedTime,
} from '@/own-time-messages';
import { correctionTarget, type CorrectionTarget } from '@/own-time/own-time';
import { correctOwnTime, isCurrentCorrection, useOwnTime } from '@/session/phone-session';

function CorrectionForm({ activity, edge, entry, leave }: CorrectionTarget & { leave: () => void }) {
  const { recorded, day, stepDay, time, reason, busy, failure, submit } = useCorrectionForm({
    entry,
    createId: randomUUID,
    send: (operationId, correction) => {
      // Behind the keyboard the answer and the button for the next try would be out of sight.
      Keyboard.dismiss();
      return correctOwnTime(operationId, entry, correction);
    },
    announce: AccessibilityInfo.announceForAccessibility,
    leave,
  });
  return (
    <Screen testID="screen-zeitkorrektur">
      <View style={styles.page}>
        <View accessible style={styles.intro}>
          <Text weight="semibold">{TIME_ACTIVITY_LABELS[activity.kind]}</Text>
          <Text>{recordedTime(edge, entry.timestamp)}</Text>
        </View>
        <Text tone="quiet">{`${CORRECTION_NOTE} ${CORRECTION_NEEDS_SIGNAL}`}</Text>
        {/* The form closes once the request is filed, so an edit made meanwhile would be lost. */}
        <DayField
          label={CORRECTION_DAY}
          value={formatBerlin(day, 'longWeekdayDate')}
          busy={busy}
          onStep={stepDay}
        />
        <TextField label={CORRECTION_TIME} kind="time" initial={recorded.time} editable={!busy} {...time} />
        <TextField label={CORRECTION_REASON} kind="reason" editable={!busy} {...reason} />
        {failure && <Text tone="danger">{CORRECTION_FAILURES[failure]}</Text>}
        {failure === 'changed' && <Button variant="outline" label={CORRECTION_RELOAD} onPress={leave} />}
        <Button label={CORRECTION_SEND} busy={busy} onPress={() => void submit()} />
      </View>
    </Screen>
  );
}

/** Asks the office to move one recorded time of the person: the `edge` of an activity of the last read. */
export default function ZeitkorrekturScreen() {
  const { activity, edge } = useLocalSearchParams<{ activity: string; edge: string }>();
  const { time, filed } = useOwnTime();
  // As the person saw it when they opened the form: a newer read may name the entry anew.
  const [target, setTarget] = useState(() => time && correctionTarget(time, activity, edge, filed));
  const router = useRouter();
  const closed = !target || !isCurrentCorrection(target.entry);
  // A successful submission behind the clock closes when this route regains focus.
  useFocusEffect(
    useCallback(() => {
      if (closed) router.dismissTo('/mehr/zeiteintraege');
    }, [closed, router]),
  );
  return closed ? null : <CorrectionForm {...target} leave={() => setTarget(null)} />;
}

const styles = StyleSheet.create({
  page: { gap: 20, padding: 16 },
  intro: { gap: 2 },
});
