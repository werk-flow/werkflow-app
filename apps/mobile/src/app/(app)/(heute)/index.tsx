import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AgeLine } from '@/components/age-line';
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

/** The drafts of jobs that are none of today's, which no visit above leads to. */
function Drafts() {
  const router = useRouter();
  const { reports, sending, failed } = useReports();
  const drafts = draftsElsewhere(reports, useDay());
  const failure = failed && <RetryBanner tone="error" message={LIST_FAILED} retry={refreshReports} />;
  if (drafts.length === 0) return failure;
  return (
    <VisitSection title={OPEN_DRAFTS}>
      {failure}
      <VisitList
        list={{ items: drafts.map((report) => ({ ...report, id: report.reportId })), overflow: false }}
        row={(report) => {
          const { state, label } = reportView(report, sending);
          const title = titleOf(report.form?.texts.title);
          const about = report.form?.jobLabel ?? null;
          return (
            <CardLink
              spoken={[title, about, label].join(', ')}
              onPress={() => router.navigate(`/einsatz/arbeitsnachweis/${report.jobId}`)}
            >
              <ReportRow title={title} about={about} state={state} status={label} />
            </CardLink>
          );
        }}
      />
    </VisitSection>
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
