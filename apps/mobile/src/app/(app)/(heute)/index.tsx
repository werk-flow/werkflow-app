import { StyleSheet, View } from 'react-native';
import { confirmDeletion } from '@/components/questions';
import { RetryBanner } from '@/components/retry-banner';
import { TimeCard } from '@/components/time-card';
import { EmptyState } from '@/components/ui/empty-state';
import { Icon } from '@/components/ui/icon';
import { Screen } from '@/components/ui/screen';
import { Heading, Text } from '@/components/ui/text';
import { useNow } from '@/components/use-now';
import { VisitCard, VisitPlaceholder } from '@/components/visit-card';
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
import {
  refreshToday,
  reloadDay,
  startNewStore,
  useClock,
  useDay,
  useMe,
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
  const { day, confirmedAt, loading, noAnswer } = useDay();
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
      {noAnswer && confirmedAt && (
        <View style={styles.age}>
          {noAnswer === 'offline' && <Icon symbol="wifi-off" size={16} role="muted-foreground" />}
          <Text size="button" tone="quiet">
            {asOf(noAnswer, confirmedAt)}
          </Text>
        </View>
      )}
      {day?.assignments.length === 0 && <EmptyState {...FREE_DAY} />}
      {day?.assignments.map((visit) => (
        <VisitCard key={visit.jobId} visit={visit} clock={clock} />
      ))}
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
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { gap: 16, padding: 16 },
  welcome: { gap: 2 },
  list: { gap: 12 },
  age: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
