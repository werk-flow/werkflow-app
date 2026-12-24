import { usePathname, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Banner } from '@/components/ui/banner';
import { needsPerson, OPEN_REPORT, REPORT_STOPPED } from '@/report-messages';
import { useReports } from '@/session/phone-session';

/** Says on every other screen that a report goes no further without its person, and leads to it. */
export function StoppedReportBanner() {
  const router = useRouter();
  const isOpen = usePathname().startsWith('/einsatz/arbeitsnachweis/');
  const stopped = useReports().reports?.find(needsPerson);
  if (!stopped || isOpen) return null;
  return (
    <View className="bg-background" style={styles.place}>
      <Banner
        tone="error"
        message={REPORT_STOPPED}
        action={{
          label: OPEN_REPORT,
          busy: false,
          onPress: () => router.navigate(`/einsatz/arbeitsnachweis/${stopped.jobId}`),
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({ place: { paddingHorizontal: 16, paddingTop: 12 } });
