import { useGlobalSearchParams, usePathname, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Banner } from '@/components/ui/banner';
import { useMaterial, useReports, useUnsentTime, useVisitOutcomes } from '@/session/phone-session';
import { stoppedWork } from '@/stopped-work';

/** The first work of the signed-in person that goes no further without them, unless the open screen shows it. */
export function useStoppedWork() {
  const path = usePathname();
  const { replaces } = useGlobalSearchParams<{ replaces?: string }>();
  const timeStopped = useUnsentTime().view?.status === 'stopped';
  const { bookings } = useMaterial();
  const { reports, waiting } = useReports();
  const outcomes = useVisitOutcomes().outcomes ?? [];
  return stoppedWork({ timeStopped, reports: reports ?? [], waiting, bookings, outcomes }, path, replaces);
}

/** Says so, and leads there. */
export function StoppedWorkBanner() {
  const router = useRouter();
  const stopped = useStoppedWork();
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
