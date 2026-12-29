import { useRouter } from 'expo-router';
import { visitClockStep } from '@/clock/visit-clock';
import { Button } from '@/components/ui/button';
import { FINISH_VISIT, outcomeView } from '@/outcome-messages';
import { useClock, useDay, usePack, useUnsentTime, useVisitOutcomes } from '@/session/phone-session';
import { takesWork } from '@/visit-states';

/** The card, the footer and a direct link all use the same permission to start or change a report. */
export function useJobOutcome(jobId: string) {
  const work = usePack(jobId);
  const { pack, noAnswer } = work;
  const { outcomes, arrived, readFailed, person, sending } = useVisitOutcomes();
  const timeStopped = useUnsentTime().view?.status === 'stopped';
  const gone = noAnswer === 'gone';
  const held = outcomes?.find((item) => item.jobId === jobId) ?? null;
  const receipt = arrived.findLast(({ report }) => report.jobId === jobId);
  const view =
    held &&
    outcomeView(held, sending, {
      state: pack?.executionState ?? null,
      timeStopped,
      gone,
    });
  const open = !!pack && !gone && takesWork(pack.executionState);
  const ready = open && !receipt?.awaitingPack;
  const retryPack = !ready && !gone && noAnswer !== null;
  const canEdit = ready && !readFailed && outcomes !== null && (!view || view.steps.change);
  // A fresh pack can show that the office has reopened a completed job.
  const reopened = open && receipt?.report.outcome === 'done' && !receipt.awaitingPack;
  const last = gone || reopened ? null : receipt?.report;
  return {
    ...work,
    jobId,
    person,
    held,
    view,
    last,
    acceptedId: receipt?.operationId,
    canEdit,
    retryPack,
    readFailed,
    loadingOutcomes: outcomes === null,
  };
}

export type JobOutcome = ReturnType<typeof useJobOutcome>;

/** The way to the report at the end of an Einsatz. It is the filled button once the clock's step is not. */
export function FinishVisit({ jobId }: { jobId: string }) {
  const router = useRouter();
  const clock = useClock().shown.state;
  const assignedToday = useDay().day?.assignments.some((job) => job.jobId === jobId) ?? false;
  const step = clock && visitClockStep(jobId, assignedToday, clock);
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
