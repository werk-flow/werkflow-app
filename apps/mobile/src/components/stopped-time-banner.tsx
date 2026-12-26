import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { OPEN_CLOCK, TIME_STOPPED } from '@/clock-messages';
import { Banner } from '@/components/ui/banner';
import { useUnsentTime } from '@/session/phone-session';

/** Says that time of the signed-in person was not recorded and waits for them, and leads to the clock. */
export function StoppedTimeBanner() {
  const router = useRouter();
  if (useUnsentTime().view?.status !== 'stopped') return null;
  return (
    <View className="bg-background" style={styles.place}>
      <Banner
        tone="error"
        message={TIME_STOPPED}
        action={{ label: OPEN_CLOCK, busy: false, onPress: () => router.navigate('/uhr') }}
      />
    </View>
  );
}

const styles = StyleSheet.create({ place: { paddingHorizontal: 16, paddingTop: 12 } });
