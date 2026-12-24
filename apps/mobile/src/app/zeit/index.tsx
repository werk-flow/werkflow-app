import { StyleSheet, View } from 'react-native';
import { PHONE_CLOCK_WRONG } from '@/clock-messages';
import { UnsentTimePanel } from '@/components/unsent-time-panel';
import { Banner } from '@/components/ui/banner';
import { Screen } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { usePhoneClockWrong } from '@/session/phone-session';

/** What the clock needs from its person: unsent time that stopped, and a phone whose clock is wrong. The clock itself follows. */
export default function ZeitScreen() {
  const clockWrong = usePhoneClockWrong();
  return (
    <Screen testID="screen-zeit">
      <View style={styles.page}>
        {clockWrong && <Banner tone="error" message={PHONE_CLOCK_WRONG} />}
        <UnsentTimePanel />
        <Text>Hier stempelst du bald ein und aus und siehst dein Zeitkonto.</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ page: { gap: 12, padding: 16 } });
