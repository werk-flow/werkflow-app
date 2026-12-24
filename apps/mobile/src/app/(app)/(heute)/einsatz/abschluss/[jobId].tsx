import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { OutcomeEditor } from '@/components/outcome-editor';
import { RetryBanner } from '@/components/retry-banner';
import { Screen } from '@/components/ui/screen';
import { SkeletonLine } from '@/components/ui/skeleton';
import { Heading, Text } from '@/components/ui/text';
import { DAY_LOADING } from '@/messages';
import { LIST_FAILED, NO_REPORT } from '@/outcome-messages';
import { refreshOutcomes, usePack, useVisitOutcomes } from '@/session/phone-session';
import { takesWork } from '@/visit-states';

/** How one Einsatz ended, as its person reports it. */
export default function OutcomeScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const { outcomes, failed, person } = useVisitOutcomes();
  const { pack, noAnswer } = usePack(jobId);
  const open = pack && noAnswer !== 'gone' && takesWork(pack.executionState);
  return (
    <Screen testID="screen-abschluss">
      <View style={styles.page}>
        {failed && <RetryBanner tone="error" message={LIST_FAILED} retry={refreshOutcomes} />}
        {open && outcomes ? (
          <>
            <Heading size="page">{pack.job.title}</Heading>
            <OutcomeEditor
              // What stands in the form is one person's in one organization, on one job.
              key={`${person} ${jobId}`}
              pack={pack}
              held={outcomes.find((outcome) => outcome.jobId === jobId) ?? null}
            />
          </>
        ) : (pack || noAnswer) && !open ? (
          <Text tone="quiet">{NO_REPORT}</Text>
        ) : failed ? null : (
          <View accessible accessibilityLabel={DAY_LOADING} style={styles.lines}>
            <SkeletonLine share={0.6} />
            <SkeletonLine share={0.4} />
            <SkeletonLine share={0.4} />
          </View>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ page: { gap: 24, padding: 16 }, lines: { gap: 12 } });
