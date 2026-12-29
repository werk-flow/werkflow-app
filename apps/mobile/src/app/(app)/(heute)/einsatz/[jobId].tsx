import { packAge } from '@/heute-messages';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AgeLine } from '@/components/age-line';
import { MaterialSection } from '@/components/material-section';
import { OutcomeCard } from '@/components/outcome-card';
import { FinishVisit, useJobOutcome, type JobOutcome } from '@/components/outcome-finish';
import { RetryBanner } from '@/components/retry-banner';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { Heading, Text } from '@/components/ui/text';
import { VisitClock } from '@/components/visit-clock';
import { VisitDetails, VisitGoal } from '@/components/visit-details';
import { VisitHead } from '@/components/visit-head';
import { VisitReports } from '@/components/visit-reports';
import { DetailsSkeleton, HeadSkeleton } from '@/components/visit-skeleton';
import { NO_ANSWER } from '@/messages';
import { refreshVisit, reloadPack, useDay, useSessionState } from '@/session/phone-session';
import {
  ALL_VISITS,
  NOT_ON_PHONE,
  NOT_YOURS,
  PACK_FAILED,
  PACK_NOT_STORED,
  PACK_STALE,
  REST_NOT_HERE,
  whenLine,
} from '@/visit-messages';
import { takesWork } from '@/visit-states';

/** In place of a job that is no longer this person's: their own report of the visit, and the way back. */
function NotYours({ outcome }: { outcome: JobOutcome }) {
  const router = useRouter();
  return (
    <>
      <Heading size="page">{NOT_YOURS.title}</Heading>
      <Text tone="quiet">{NOT_YOURS.hint}</Text>
      <OutcomeCard outcome={outcome} />
      <View style={styles.back}>
        <Button variant="outline" label={ALL_VISITS} onPress={() => router.dismissTo('/')} />
      </View>
    </>
  );
}

/** One Einsatz: the work pack of its job, from the phone at once and then from the server. Its actions are the clock and the report at its end. */
function Visit({ outcome }: { outcome: JobOutcome }) {
  const { jobId, pack, noAnswer, notStored } = outcome;
  const { day } = useDay();
  const session = useSessionState();
  const check = session.status === 'signedIn' ? session.check : null;
  const offline = check === 'offline' || noAnswer === 'offline';
  // Without the job's pack, what waits on this phone for it still shows.
  const kept = (
    <>
      <VisitReports jobId={jobId} evidence={null} />
      <MaterialSection jobId={jobId} pack={null} offline={offline} bookable={false} />
    </>
  );
  if (noAnswer === 'gone')
    return (
      <>
        <NotYours outcome={outcome} />
        {kept}
      </>
    );

  // What the day already says of the job shows at once.
  const assignment = day?.assignments.find((candidate) => candidate.jobId === jobId);
  const job = pack?.job ?? assignment;
  const goal = job?.requestedOutcome;
  const retry = () => reloadPack(jobId);
  return (
    <>
      {/* Otherwise the banner under the header says it (components/session-banner.tsx). */}
      {noAnswer && check === 'confirmed' ? (
        <RetryBanner
          tone={noAnswer === 'offline' ? 'info' : 'error'}
          message={
            noAnswer === 'offline' ? NO_ANSWER.offline : pack ? `${PACK_FAILED}. ${PACK_STALE}` : PACK_FAILED
          }
          retry={retry}
        />
      ) : notStored ? (
        <RetryBanner tone="error" message={PACK_NOT_STORED} retry={retry} />
      ) : null}
      {pack ? (
        <AgeLine
          noAnswer={offline ? 'offline' : noAnswer}
          age={packAge(offline ? 'offline' : noAnswer, pack.confirmedAt)}
        />
      ) : null}
      {job ? (
        <VisitHead
          job={job}
          when={whenLine(assignment ?? null, pack?.job ?? null)}
          executionState={pack?.executionState ?? null}
          highPriority={pack?.job.priority === 'hoch'}
        />
      ) : noAnswer ? null : (
        <HeadSkeleton />
      )}
      {goal ? <VisitGoal goal={goal} /> : null}
      <OutcomeCard outcome={outcome} />
      {pack && takesWork(pack.executionState) ? (
        <VisitClock jobId={jobId} assignedToday={Boolean(assignment)} />
      ) : null}
      {pack ? (
        <VisitDetails pack={pack} offline={offline} />
      ) : !noAnswer ? (
        <DetailsSkeleton />
      ) : noAnswer === 'offline' ? (
        <Text tone="quiet">{assignment ? REST_NOT_HERE : NOT_ON_PHONE}</Text>
      ) : null}
      {pack || !noAnswer ? null : kept}
    </>
  );
}

export default function EinsatzScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const outcome = useJobOutcome(jobId);
  return (
    <Screen
      testID="screen-einsatz"
      refresh={() => refreshVisit(jobId)}
      footer={outcome.canEdit && !outcome.held && <FinishVisit jobId={jobId} />}
    >
      <View style={styles.page}>
        <Visit key={jobId} outcome={outcome} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { gap: 16, padding: 16 },
  back: { alignItems: 'flex-start' },
});
