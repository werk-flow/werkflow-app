import { VISIT_OUTCOME_LABELS } from '@werkflow/copy/visit-outcome';
import type { ComponentProps } from 'react';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AgeLine } from '@/components/age-line';
import { OutcomeFailure } from '@/components/outcome-card';
import { confirmDeletion } from '@/components/questions';
import { RetryBanner } from '@/components/retry-banner';
import { TimeCard } from '@/components/time-card';
import { CardLink } from '@/components/ui/card-link';
import { EmptyState } from '@/components/ui/empty-state';
import { Screen } from '@/components/ui/screen';
import { Heading, Text } from '@/components/ui/text';
import { useNow } from '@/components/use-now';
import { VisitCard, VisitPlaceholder } from '@/components/visit-card';
import { ReportRow } from '@/components/visit-reports';
import { VisitList, VisitSection } from '@/components/visit-section';
import { draftsElsewhere } from '@/heute/drafts-elsewhere';
import { timeOf } from '@/heute/visits';
import { DECISION, decisionStop, decisionLine, WAITING_HERE } from '@/decision-messages';
import { asOf, dateLine, FREE_DAY, greetingLine, NO_DAY_STEP, NO_DAY_TITLE } from '@/heute-messages';
import {
  DAY_LOADING,
  DAY_NOT_STORED,
  DAY_TITLE,
  NEW_STORE_QUESTION,
  NO_ANSWER,
  NO_DAY,
  START_NEW_STORE,
  STORE_UNREADABLE,
} from '@/messages';
import { OPEN_OUTCOMES, outcomeView, YOUR_REPORT } from '@/outcome-messages';
import { LIST_FAILED, OPEN_DRAFTS, reportView, titleOf } from '@/report-messages';
import {
  refreshReports,
  refreshToday,
  reloadDay,
  startNewStore,
  useClock,
  useDay,
  useMe,
  useReports,
  useSessionState,
  useUnsentTime,
  useVisitOutcomes,
} from '@/session/phone-session';

/** What is wrong with the day or its place on the phone, with the step that helps. */
function DayNotices() {
  const { noAnswer, storage } = useDay();
  const session = useSessionState();
  // Otherwise the banner under the header says it (components/session-banner.tsx).
  const onlyDayFailed = session.status === 'signedIn' && session.check === 'confirmed' && noAnswer;
  return (
    <>
      {storage === 'unreadable' && (
        <RetryBanner
          tone="error"
          message={STORE_UNREADABLE}
          label={START_NEW_STORE}
          retry={async () => {
            if (await confirmDeletion(NEW_STORE_QUESTION)) await startNewStore();
          }}
        />
      )}
      {onlyDayFailed ? (
        <RetryBanner
          tone={onlyDayFailed === 'offline' ? 'info' : 'error'}
          message={NO_ANSWER[onlyDayFailed]}
          retry={reloadDay}
        />
      ) : (
        storage === 'failed' && <RetryBanner tone="error" message={DAY_NOT_STORED} retry={reloadDay} />
      )}
    </>
  );
}

function Welcome() {
  const now = useNow(60_000);
  const me = useMe();
  return (
    <View style={styles.welcome}>
      <Heading size="page">{greetingLine(now, me?.name ?? null)}</Heading>
      <Text size="button" tone="quiet">
        {dateLine(now)}
      </Text>
    </View>
  );
}

/** Today's visits, or why there are none and what comes next. */
function Visits() {
  const state = useDay();
  const { day, loading, noAnswer } = state;
  const age = asOf(state);
  const { state: clock } = useClock().shown;
  if (!day && !noAnswer)
    return loading ? (
      <View accessible accessibilityLabel={DAY_LOADING} style={styles.list}>
        <VisitPlaceholder />
        <VisitPlaceholder />
      </View>
    ) : null;
  if (!day && noAnswer)
    return <EmptyState title={NO_DAY_TITLE} reason={NO_DAY[noAnswer]} nextStep={NO_DAY_STEP[noAnswer]} />;
  return (
    <>
      {age && <AgeLine noAnswer={noAnswer} age={age} />}
      {day?.assignments.length === 0 && <EmptyState {...FREE_DAY} />}
      {day?.assignments.map((visit) => (
        <VisitCard key={visit.jobId} visit={visit} clock={clock} />
      ))}
    </>
  );
}

/** Work the phone still holds, with a way back when none of today's visits leads there. */
type Kept = ComponentProps<typeof ReportRow> & { id: string; open: () => void };
function KeptList({ title, items }: { title: string; items: Kept[] }) {
  if (!items.length) return null;
  return (
    <VisitSection title={title}>
      <VisitList
        list={{ items, overflow: false }}
        row={({ open, title, about, state, status }) => (
          <CardLink spoken={[title, about, status].filter(Boolean).join(', ')} onPress={open}>
            <ReportRow title={title} about={about} state={state} status={status} />
          </CardLink>
        )}
      />
    </VisitSection>
  );
}

function Drafts() {
  const router = useRouter();
  const day = useDay();
  const { reports, waiting, sending, failed } = useReports();
  const visits = useVisitOutcomes();
  const timeStopped = useUnsentTime().view?.status === 'stopped';
  const drafts = draftsElsewhere([...(reports ?? []), ...waiting], day).map((report): Kept => {
    const open = () => router.navigate(`/einsatz/arbeitsnachweis/${report.jobId}`);
    if (!('form' in report)) {
      const stopped = decisionStop(report);
      const lost = report.refusal === 'forbidden';
      return {
        id: report.reportId,
        title: lost ? DECISION : titleOf(report.title),
        about: lost ? null : decisionLine(report.answer),
        state: stopped ? 'problem' : 'waiting',
        status: stopped ?? WAITING_HERE,
        open,
      };
    }
    const { state, label } = reportView(report, sending);
    return {
      id: report.reportId,
      title: titleOf(report.form?.texts.title),
      about: report.form?.jobLabel ?? null,
      state,
      status: label,
      open,
    };
  });
  const outcomes = draftsElsewhere(visits.outcomes, day).map((outcome) => {
    const { state, label } = outcomeView(outcome, visits.sending, { state: null, timeStopped });
    return {
      id: outcome.operationId,
      title: outcome.report ? VISIT_OUTCOME_LABELS[outcome.report.outcome] : YOUR_REPORT,
      about: `${dateLine(new Date(outcome.capturedAt))}, ${timeOf(outcome.capturedAt)}`,
      state,
      status: label,
      open: () => router.navigate(`/einsatz/${outcome.jobId}`),
    };
  });
  return (
    <>
      {failed && <RetryBanner tone="error" message={LIST_FAILED} retry={refreshReports} />}
      <KeptList title={OPEN_DRAFTS} items={drafts} />
      <OutcomeFailure />
      <KeptList title={OPEN_OUTCOMES} items={outcomes} />
    </>
  );
}

/** The start of a field worker's day: their time, and today's visits, with signal and without. */
export default function HeuteScreen() {
  return (
    <Screen testID="screen-heute" refresh={refreshToday}>
      <View style={styles.page}>
        <DayNotices />
        <Welcome />
        <TimeCard />
        <View style={styles.list}>
          <Heading size="section">{DAY_TITLE}</Heading>
          <Visits />
        </View>
        <Drafts />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { gap: 16, padding: 16 },
  welcome: { gap: 2 },
  list: { gap: 12 },
});
