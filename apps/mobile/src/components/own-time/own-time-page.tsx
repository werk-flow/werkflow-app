import { useFocusEffect } from 'expo-router';
import { useCallback, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { RetryBanner } from '@/components/retry-banner';
import { Screen } from '@/components/ui/screen';
import { Heading, Text } from '@/components/ui/text';
import { DAY_LOADING, NO_ANSWER } from '@/messages';
import { noOwnTime } from '@/own-time-messages';
import type { OwnTimeView } from '@/own-time/own-time';
import {
  refreshOwnTime,
  reloadOwnTime,
  showOwnTime,
  useOwnTime,
  useSessionState,
} from '@/session/phone-session';

/**
 * A screen of the person's own time: `skeleton` until the first answer, then `children`. They stay
 * while a later answer is missing, under the banner that says so.
 */
export function OwnTimePage({
  testID,
  failed,
  skeleton,
  children,
}: {
  testID: string;
  /** What the screen says when the server could not answer. */
  failed: string;
  skeleton: ReactNode;
  children: (time: OwnTimeView) => ReactNode;
}) {
  const { time, noAnswer } = useOwnTime();
  const session = useSessionState();
  useFocusEffect(useCallback(() => showOwnTime(), []));
  // Otherwise the banner under the header says it (components/session-banner.tsx).
  const onlyThisFailed = session.status === 'signedIn' && session.check === 'confirmed' && noAnswer;
  return (
    <Screen testID={testID} refresh={refreshOwnTime}>
      <View style={styles.page}>
        {onlyThisFailed ? (
          <RetryBanner
            tone={onlyThisFailed === 'offline' ? 'info' : 'error'}
            message={onlyThisFailed === 'offline' ? NO_ANSWER.offline : failed}
            retry={reloadOwnTime}
          />
        ) : null}
        {time ? (
          children(time)
        ) : !noAnswer ? (
          <View accessible accessibilityLabel={DAY_LOADING} style={styles.page}>
            {skeleton}
          </View>
        ) : onlyThisFailed === 'failed' ? null : (
          <Text>{noOwnTime(noAnswer, failed)}</Text>
        )}
      </View>
    </Screen>
  );
}

/** A part of the page under its heading. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Heading size="section">{title}</Heading>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: 24, padding: 16 },
  section: { gap: 4 },
});
