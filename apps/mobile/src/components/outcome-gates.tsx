import { ownClockCountsOnJob } from '@werkflow/domain/own-job-clock';
import { StyleSheet, View } from 'react-native';
import { needsReview } from '@/clock/clock';
import { useClockOutside } from '@/components/clock-outside';
import { ClockReview } from '@/components/clock-parts';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { openJobOnWeb } from '@/components/web-pages';
import { END_TIME, GATES_INTRO, gateWords, JOB_ON_WEB } from '@/outcome-messages';

/** What keeps the job from completing, each with who clears it, and the steps there are from here. */
export function OutcomeGates({
  gates,
  jobId,
  jobNumber,
  endsTime = false,
}: {
  gates: readonly string[];
  jobId: string;
  jobNumber: string | null;
  /** The screen's own button ends the time, so the list offers no second one. */
  endsTime?: boolean;
}) {
  const { clock, act } = useClockOutside();
  if (gates.length === 0) return null;
  const ownTime = clock !== null && ownClockCountsOnJob(clock, jobId);
  const rows = gates.map((gate) => ({ gate, ...gateWords(gate, ownTime) }));
  return (
    <View style={styles.list}>
      <Text tone="quiet">{GATES_INTRO}</Text>
      {rows.map(({ gate, sentence, hint, step }) => (
        <View key={gate} className="rounded-md border border-border" style={styles.row}>
          <Text weight="medium">{sentence}</Text>
          {hint && <Text tone="quiet">{hint}</Text>}
          {step === 'endTime' &&
            !endsTime &&
            (clock && needsReview(clock) ? (
              <ClockReview />
            ) : (
              <Button variant="outline" label={END_TIME} onPress={() => void act(null)} />
            ))}
        </View>
      ))}
      {rows.some(({ step }) => step === 'web') && (
        <View style={styles.web}>
          <Button variant="link" label={JOB_ON_WEB} onPress={() => openJobOnWeb(jobNumber)} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 8 },
  row: { gap: 4, paddingHorizontal: 12, paddingVertical: 10 },
  // The link's words stand under the rows' edge, and its touch reaches beyond.
  web: { alignItems: 'flex-start', marginLeft: -8 },
});
