import { StyleSheet, View } from 'react-native';
import { confirmDeletion } from '@/components/questions';
import { RetryBanner } from '@/components/retry-banner';
import { Screen } from '@/components/ui/screen';
import { Heading, Text } from '@/components/ui/text';
import {
  DAY_LOADING,
  DAY_NOT_STORED,
  DAY_TITLE,
  dayCount,
  NEW_STORE_QUESTION,
  NO_ANSWER,
  NO_DAY,
  START_NEW_STORE,
  STORE_UNREADABLE,
} from '@/messages';
import { reloadDay, startNewStore, useDay, useSessionState } from '@/session/phone-session';
import type { DayState } from '@/store/day';

function content({ day, loading, noAnswer }: DayState): string | null {
  if (day) return dayCount(day.assignments.reduce((count, { visits }) => count + visits.length, 0));
  if (noAnswer) return NO_DAY[noAnswer];
  return loading ? DAY_LOADING : null;
}

/** How many visits the person has today, with signal and without. The visits follow (werk-flow/werkflow-planning#702). */
export default function HeuteScreen() {
  const day = useDay();
  const session = useSessionState();
  // Otherwise the banner under the header says it (components/session-banner.tsx).
  const onlyDayFailed = session.status === 'signedIn' && session.check === 'confirmed' && day.noAnswer;
  const text = content(day);
  return (
    <Screen testID="screen-heute">
      <View style={styles.page}>
        {day.storage === 'unreadable' ? (
          <RetryBanner
            tone="error"
            message={STORE_UNREADABLE}
            label={START_NEW_STORE}
            retry={async () => {
              if (await confirmDeletion(NEW_STORE_QUESTION)) await startNewStore();
            }}
          />
        ) : null}
        {onlyDayFailed ? (
          <RetryBanner
            tone={onlyDayFailed === 'offline' ? 'info' : 'error'}
            message={NO_ANSWER[onlyDayFailed]}
            retry={reloadDay}
          />
        ) : day.storage === 'failed' ? (
          <RetryBanner tone="error" message={DAY_NOT_STORED} retry={reloadDay} />
        ) : null}
        <Heading size="page">{DAY_TITLE}</Heading>
        {text ? <Text>{text}</Text> : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ page: { gap: 12, padding: 16 } });
