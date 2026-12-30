import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { OutcomeEditor } from '@/components/outcome-editor';
import { OutcomeFailure } from '@/components/outcome-card';
import { useJobOutcome, type JobOutcome } from '@/components/outcome-finish';
import { RetryBanner } from '@/components/retry-banner';
import { Banner } from '@/components/ui/banner';
import { Screen } from '@/components/ui/screen';
import { SkeletonLine } from '@/components/ui/skeleton';
import { Heading, Text } from '@/components/ui/text';
import { DAY_LOADING, NO_ANSWER } from '@/messages';
import { ALREADY_SENT, NO_REPORT } from '@/outcome-messages';
import { reloadPack, saveOutcome } from '@/session/phone-session';
import { PACK_FAILED } from '@/visit-messages';

function Report({ outcome }: { outcome: JobOutcome }) {
  const { jobId, pack, held, canEdit, readFailed, loadingOutcomes, retryPack } = outcome;
  // Undefined until the first editable read. Null means the worker started a new report.
  const [opening, setOpening] = useState<JobOutcome['held'] | undefined>(canEdit ? held : undefined);
  const [saving, setSaving] = useState<string>();
  if (opening === undefined && canEdit) setOpening(held);
  if (opening !== undefined) {
    const same = opening?.operationId === held?.operationId;
    const sealed =
      opening && (opening.operationId === outcome.acceptedId || (same && held?.state === 'sent'));
    // The store publishes our replacement before the route finishes closing.
    const ownSave = saving !== undefined && (saving === held?.operationId || saving === outcome.acceptedId);
    const canSubmit = (same && canEdit) || (ownSave && !readFailed);
    return (
      <>
        {pack && <Heading size="page">{pack.job.title}</Heading>}
        {!readFailed && sealed && (
          <Banner tone="info" message={`${ALREADY_SENT.title}. ${ALREADY_SENT.message}`} />
        )}
        {!readFailed && !sealed && !canSubmit && !retryPack && pack && <Text tone="quiet">{NO_REPORT}</Text>}
        <OutcomeEditor
          jobId={jobId}
          pack={pack}
          held={opening}
          canSubmit={canSubmit}
          onSave={(entry) => {
            setSaving(entry.operationId);
            return saveOutcome(entry, opening?.operationId ?? null);
          }}
        />
      </>
    );
  }
  if (readFailed || retryPack) return null;
  if (!pack || loadingOutcomes)
    return (
      <View accessible accessibilityLabel={DAY_LOADING} style={styles.lines}>
        <SkeletonLine share={0.6} />
        <SkeletonLine share={0.4} />
        <SkeletonLine share={0.4} />
      </View>
    );
  return <Text tone="quiet">{NO_REPORT}</Text>;
}

/** How one Einsatz ended, as its person reports it. */
export default function OutcomeScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const outcome = useJobOutcome(jobId);
  return (
    <Screen testID="screen-abschluss">
      <View style={styles.page}>
        {outcome.noAnswer === 'gone' ? (
          <Text tone="quiet">{NO_REPORT}</Text>
        ) : (
          <>
            <OutcomeFailure jobId={jobId} />
            {outcome.retryPack && (
              <RetryBanner
                tone={outcome.noAnswer === 'offline' ? 'info' : 'error'}
                message={outcome.noAnswer === 'offline' ? NO_ANSWER.offline : PACK_FAILED}
                retry={() => reloadPack(jobId)}
              />
            )}
            <Report key={`${outcome.person} ${jobId}`} outcome={outcome} />
          </>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ page: { gap: 24, padding: 16 }, lines: { gap: 12 } });
