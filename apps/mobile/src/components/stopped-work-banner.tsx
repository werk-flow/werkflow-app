import { useGlobalSearchParams, usePathname, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Banner } from '@/components/ui/banner';
import { useMaterial, useReports, useUnsentTime } from '@/session/phone-session';
import { stoppedWork } from '@/stopped-work';

/** Says that work of the signed-in person goes no further without them, and leads to the first of it. */
export function StoppedWorkBanner() {
  const router = useRouter();
  const path = usePathname();
  const { replaces } = useGlobalSearchParams<{ replaces?: string }>();
  const timeStopped = useUnsentTime().view?.status === 'stopped';
  const { bookings } = useMaterial();
  const stopped = stoppedWork({ timeStopped, reports: useReports().reports ?? [], bookings }, path, replaces);
  if (!stopped) return null;
  const { message, label, to } = stopped;
  return (
    <View className="bg-background" style={styles.place}>
      <Banner
        tone="error"
        message={message}
        action={{ label, busy: false, onPress: () => router.navigate(to) }}
      />
    </View>
  );
}

const styles = StyleSheet.create({ place: { paddingHorizontal: 16, paddingTop: 12 } });
