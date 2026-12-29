import { StyleSheet, View } from 'react-native';
import { CLOCK_LOADING } from '@/clock-messages';
import { visitClockStep } from '@/clock/visit-clock';
import { CLOCK_SYMBOLS } from '@/components/clock-parts';
import { ClockMarker, ClockTrouble, useClockOutside } from '@/components/clock-outside';
import { Button } from '@/components/ui/button';
import { SkeletonLine } from '@/components/ui/skeleton-line';
import { Text } from '@/components/ui/text';
import { useNow } from '@/components/use-now';
import { VisitSection } from '@/components/visit-section';
import { activityLine, jobLine } from '@/heute-messages';
import { useClock, useVisitOutcomes } from '@/session/phone-session';
import { CLOCK_STEPS, OWN_TIME } from '@/visit-messages';
import { isReportedDone } from '@/visit-outcome/visit-outcomes';

const SYMBOLS = { start: CLOCK_SYMBOLS.work, switch: CLOCK_SYMBOLS.job, end: CLOCK_SYMBOLS.end };

/** The person's clock on an Einsatz: what runs, and the one step it has for this job. */
export function VisitClock({ jobId, assignedToday }: { jobId: string; assignedToday: boolean }) {
  const { ready, failed } = useClock();
  const { clock, act, settle } = useClockOutside();
  const now = useNow(60_000);
  const step = clock && visitClockStep(jobId, assignedToday, clock);
  const isDone = isReportedDone(useVisitOutcomes(), jobId);
  // Time that runs elsewhere names its job: the step brings it over.
  const elsewhere = clock && step?.kind !== 'end' ? jobLine(clock) : null;
  return (
    <VisitSection title={OWN_TIME}>
      {(clock || !failed) && (
        <View>
          <View style={styles.running}>
            <Text>{clock ? activityLine(clock, now) : CLOCK_LOADING}</Text>
            <ClockMarker />
          </View>
          {elsewhere && (
            <Text size="button" tone="quiet">
              {elsewhere}
            </Text>
          )}
        </View>
      )}
      {step && (
        <Button
          label={CLOCK_STEPS[step.kind]}
          symbol={SYMBOLS[step.kind]}
          variant={step.kind === 'end' || isDone ? 'outline' : 'primary'}
          busy={!ready}
          onPress={() => void act(step.selection)}
        />
      )}
      {!clock && !failed && <SkeletonLine width="100%" height={48} />}
      <ClockTrouble clock={clock} settle={settle} />
    </VisitSection>
  );
}

const styles = StyleSheet.create({
  // As high as the marker, so that nothing moves when it comes and goes.
  running: { minHeight: 24, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
});
