import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { ReportPage } from '@/components/report-page';
import { RetryBanner } from '@/components/retry-banner';
import { Screen } from '@/components/ui/screen';
import { SkeletonLine } from '@/components/ui/skeleton';
import { DAY_LOADING } from '@/messages';
import { LIST_FAILED } from '@/report-messages';
import { refreshReports, useReports } from '@/session/phone-session';

/** The Arbeitsnachweise of one job on this phone, and the form of the one its person writes. */
export default function ReportScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const { reports, failed, person } = useReports();
  return (
    <Screen testID="screen-arbeitsnachweis">
      <View style={styles.page}>
        {failed && <RetryBanner tone="error" message={LIST_FAILED} retry={refreshReports} />}
        {/* What stands in the form is one person's in one organization, on one job. */}
        {reports && <ReportPage key={`${person} ${jobId}`} jobId={jobId} reports={reports} />}
        {!reports && !failed && (
          <View accessible accessibilityLabel={DAY_LOADING} style={styles.lines}>
            <SkeletonLine share={0.6} />
            <SkeletonLine share={0.4} />
            <SkeletonLine share={0.8} />
          </View>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ page: { gap: 24, padding: 16 }, lines: { gap: 12 } });
