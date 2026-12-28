import { useEffect, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { ReportPage } from '@/components/report-page';
import { RetryBanner } from '@/components/retry-banner';
import { Screen } from '@/components/ui/screen';
import { SkeletonLine } from '@/components/ui/skeleton';
import { DAY_LOADING } from '@/messages';
import { LIST_FAILED } from '@/report-messages';
import { leftReport, useReports } from '@/session/phone-session';

/** The Arbeitsnachweise of one job on this phone, and the form of the one its person writes. */
export default function ReportScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const { person } = useReports();
  return <ReportContents key={`${person} ${jobId}`} jobId={jobId} />;
}

function ReportContents({ jobId }: { jobId: string }) {
  const { reports, failed } = useReports();
  const [initial, setInitial] = useState<'loading' | 'ready' | 'failed'>('loading');
  useEffect(() => {
    let active = true;
    void leftReport().then((ok) => {
      if (active) setInitial(ok ? 'ready' : 'failed');
    });
    return () => {
      active = false;
    };
  }, []);
  const retry = async () => {
    if (await leftReport()) setInitial('ready');
  };
  const problem = failed || initial === 'failed';
  return (
    <Screen testID="screen-arbeitsnachweis">
      <View style={styles.page}>
        {problem && <RetryBanner tone="error" message={LIST_FAILED} retry={retry} />}
        {/* What stands in the form is one person's in one organization, on one job. */}
        {initial === 'ready' && reports && <ReportPage jobId={jobId} reports={reports} />}
        {initial === 'loading' && !problem && (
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
