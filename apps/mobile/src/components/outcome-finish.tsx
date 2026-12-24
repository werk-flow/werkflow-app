import { useRouter } from 'expo-router';
import { visitClockStep } from '@/clock/visit-clock';
import { Button } from '@/components/ui/button';
import { FINISH_VISIT } from '@/outcome-messages';
import { useClock, usePack, useVisitOutcomes } from '@/session/phone-session';
import { takesWork } from '@/visit-states';

/**
 * Whether the Einsatz offers a report of how it ended: in the states of the job that take one, and while
 * none lies on the phone. After „Erledigt“ arrived, the pack from before it no longer counts.
 */
export function useOutcomeOffered(jobId: string): boolean {
  const { pack, noAnswer } = usePack(jobId);
  const { outcomes, arrived } = useVisitOutcomes();
  if (!pack || noAnswer === 'gone' || !takesWork(pack.executionState)) return false;
  const isDone = arrived.some(
    ({ report, at }) =>
      report.jobId === jobId && report.outcome === 'done' && Date.parse(at) >= Date.parse(pack.confirmedAt),
  );
  return !isDone && outcomes !== null && !outcomes.some((outcome) => outcome.jobId === jobId);
}

/** The way to the report at the end of an Einsatz. It is the filled button once the clock's step is not. */
export function FinishVisit({ jobId }: { jobId: string }) {
  const router = useRouter();
  const clock = useClock().shown.state;
  const step = clock && visitClockStep(jobId, clock);
  const main = clock !== null && (step === null || step.kind === 'end');
  return (
    <Button
      label={FINISH_VISIT}
      symbol="check"
      variant={main ? 'primary' : 'outline'}
      onPress={() => router.navigate(`/einsatz/abschluss/${jobId}`)}
    />
  );
}
