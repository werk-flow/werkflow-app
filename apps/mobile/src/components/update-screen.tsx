import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { OPEN_ON_WEB, STORAGE_FAILED } from '@/clock-messages';
import { Facts } from '@/components/facts';
import { LegalLinks } from '@/components/legal-links';
import { questionsBefore } from '@/components/questions';
import { RetryBanner } from '@/components/retry-banner';
import { useSignOut } from '@/components/sign-out';
import { StandaloneScreen } from '@/components/standalone-screen';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Heading, Text } from '@/components/ui/text';
import { UnsentTimePanel } from '@/components/unsent-time-panel';
import { openTimeOnWeb } from '@/components/web-pages';
import { EMBEDDED_VARIANT } from '@/embedded-variant';
import {
  RECORD_ON_WEB,
  tapNotSaved,
  TIME_KEPT,
  UPDATE_APP,
  UPDATE_HELP,
  UPDATE_REASON,
  UPDATE_TITLE,
} from '@/messages';
import { RUNNING_APP } from '@/running-app';
import {
  retryClock,
  saveTapAgain,
  signOutHere,
  useClock,
  useUnsentTime,
  useUnsentTimeWaits,
} from '@/session/phone-session';
import { APP_VARIANTS } from '@/variant';

const STORE_PAGE = APP_VARIANTS[EMBEDDED_VARIANT].storePages[RUNNING_APP.platform];

/** Where the screen shows no time of the person's own: the phone may hold somebody's all the same. */
function TimeKept() {
  return useUnsentTimeWaits() && <Banner tone="info" message={TIME_KEPT} />;
}

/** All that is left of an app the server no longer answers: the way to the update, what the phone keeps, and the sign-out. */
export function UpdateScreen() {
  const [webError, setWebError] = useState<string | null>(null);
  const { view, failed } = useUnsentTime();
  const { unsaved, nothingWaits, wrongClock } = useClock();
  const { busy, run } = useSignOut(() => signOutHere(questionsBefore('signOut')));
  return (
    <StandaloneScreen testID="screen-aktualisieren">
      <View style={styles.page}>
        <View className="rounded-lg border border-border bg-card" style={styles.card}>
          <Heading size="page">{UPDATE_TITLE}</Heading>
          <Text>{UPDATE_REASON}</Text>
          {STORE_PAGE ? (
            <Button label={UPDATE_APP} onPress={() => void Linking.openURL(STORE_PAGE)} />
          ) : (
            <Text weight="semibold">{UPDATE_HELP}</Text>
          )}
          <Facts rows={[['Version', RUNNING_APP.version]]} />
        </View>
        {unsaved && (
          <RetryBanner
            tone="error"
            message={tapNotSaved(wrongClock)}
            waits={wrongClock === 'refused'}
            retry={async () => void (await saveTapAgain())}
          />
        )}
        <UnsentTimePanel outdated />
        {failed && <RetryBanner tone="error" message={STORAGE_FAILED} retry={retryClock} />}
        {!view && !failed && <TimeKept />}
        {nothingWaits && (
          <View style={styles.meanwhile}>
            <Text tone="quiet">{RECORD_ON_WEB}</Text>
            {webError && <Banner tone="error" message={webError} />}
            <Button
              variant="outline"
              label={OPEN_ON_WEB}
              onPress={() => void openTimeOnWeb().then(setWebError)}
            />
          </View>
        )}
        <Button variant="danger" label="Abmelden" busy={busy} onPress={() => void run()} />
      </View>
      <LegalLinks />
    </StandaloneScreen>
  );
}

const styles = StyleSheet.create({
  page: { gap: 16 },
  card: { gap: 16, padding: 12 },
  meanwhile: { alignItems: 'flex-start', gap: 8 },
});
