import { useLocalSearchParams, useNavigation } from 'expo-router';
import { useLayoutEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { CustomerReview } from '@/components/customer-review';
import { confirmDeletion } from '@/components/questions';
import { RetryBanner } from '@/components/retry-banner';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { SkeletonLine } from '@/components/ui/skeleton';
import { Heading, Text } from '@/components/ui/text';
import type { Comparison } from '@/customer-decisions/decisions';
import { differences } from '@/customer-decisions/facts';
import { DECISION_LOST, decisionLine } from '@/decision-messages';
import {
  ANSWERED,
  COMPARE_FAILED,
  CURRENT,
  FRESH,
  MISSING,
  OFFICE,
  OFFICE_QUESTION,
  OFFICE_FAILED,
  OLD_ANSWER,
  OLD_SIGNED,
  SAME_CONTENT,
  SHOW,
  SIGNAL,
  UNCHANGED,
  versionNumber,
  VOIDED,
} from '@/comparison-messages';
import { refreshReports, reportDecisions, useReports, usePack } from '@/session/phone-session';

export default function CompareReport() {
  const { reportId } = useLocalSearchParams<{ reportId: string }>();
  const { person } = useReports();
  return <ComparisonPage key={person + reportId} id={reportId} />;
}

function ComparisonPage({ id }: { id: string }) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof reportDecisions.compare>> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [review, setReview] = useState<'open' | 'interrupted' | null>(null);
  const { reports, waiting, failed } = useReports();
  const local = reports?.find((row) => row.reportId === id);
  const pending = waiting.find((row) => row.reportId === id);
  const jobId = result && typeof result !== 'string' ? result.jobId : (local?.jobId ?? pending?.jobId);
  const { noAnswer } = usePack(jobId ?? '');
  const gone =
    local?.decision?.edit === 'forbidden' ||
    pending?.refusal === 'forbidden' ||
    (!!jobId && noAnswer === 'gone');
  const navigation = useNavigation();
  const missing = failed || (!local && !pending);
  const blocked = gone || missing || review === 'interrupted';
  // Revoke the same guard checked before dispatch and under the SQLite write lock.
  useLayoutEffect(() => {
    if (blocked) return;
    let live = true;
    void reportDecisions
      .compare(id, () => live)
      .then((value) => {
        if (live) setResult(value);
      });
    return () => {
      live = false;
    };
  }, [id, attempt, blocked]);
  const close = () => {
    if (navigation.isFocused()) navigation.goBack();
  };
  const retry = async () => {
    setResult(null);
    if (missing) return refreshReports();
    setAttempt((value) => value + 1);
  };
  if (review && result && typeof result !== 'string' && result.preview) {
    // Once access is interrupted, only the worker may start a new review.
    const unavailable = blocked || !result.current();
    if (unavailable && review === 'open') setReview('interrupted');
    return <CustomerReview preview={result.preview} unavailable={unavailable} close={close} back={close} />;
  }
  return (
    <Screen testID="screen-vergleich">
      <View style={styles.page}>
        {gone ? (
          <Text tone="danger">{DECISION_LOST}</Text>
        ) : missing || typeof result === 'string' || (result && !result.current()) ? (
          <RetryBanner tone="error" message={result === 'offline' ? SIGNAL : COMPARE_FAILED} retry={retry} />
        ) : result === null ? (
          <>
            <SkeletonLine share={0.6} />
            <SkeletonLine share={0.8} />
          </>
        ) : (
          <Changes comparison={result} show={() => setReview('open')} close={close} />
        )}
      </View>
    </Screen>
  );
}

function Changes({
  comparison,
  show,
  close,
}: {
  comparison: Comparison;
  show: () => void;
  close: () => void;
}) {
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  const { previous, latest, signed, preview } = comparison;
  const changes = latest ? differences(previous, latest) : [];
  const old = signed ? OLD_SIGNED : OLD_ANSWER;
  const leave = async () => {
    if (state === 'busy') return;
    setState('busy');
    if (!(await confirmDeletion(OFFICE_QUESTION))) return setState('ready');
    if (await comparison.office()) close();
    else setState('failed');
  };
  return (
    <>
      <Heading size="section">{previous.title}</Heading>
      <Text>
        {old} · {versionNumber('revisionNumber' in previous ? previous.revisionNumber : 1)}
      </Text>
      {latest && (
        <Text>
          {CURRENT} · {versionNumber(latest.revisionNumber)}
        </Text>
      )}
      {changes.map(({ label, before, after }, index) => (
        <View key={index} className="rounded-lg border border-border bg-card" style={styles.change}>
          <Heading size="section">{label}</Heading>
          <Text size="hint" tone="quiet">
            {old}
          </Text>
          <Text>{before ?? MISSING}</Text>
          <Text size="hint" tone="quiet">
            {CURRENT}
          </Text>
          <Text weight="medium">{after ?? MISSING}</Text>
        </View>
      ))}
      {!latest ? (
        <Text>{VOIDED}</Text>
      ) : latest.decision ? (
        <>
          <Text>{ANSWERED}</Text>
          <Text weight="medium">{decisionLine(latest.decision)}</Text>
        </>
      ) : !preview ? (
        <Text>{UNCHANGED}</Text>
      ) : (
        <>
          {!changes.length && <Text>{SAME_CONTENT}</Text>}
          <Text>{FRESH}</Text>
          <Button label={SHOW} onPress={show} busy={state === 'busy'} />
        </>
      )}
      {state === 'failed' && <Text tone="danger">{OFFICE_FAILED}</Text>}
      <Button
        label={OFFICE}
        variant={preview ? 'outline' : 'primary'}
        busy={state === 'busy'}
        onPress={() => void leave()}
      />
    </>
  );
}

const styles = StyleSheet.create({ page: { gap: 16, padding: 16 }, change: { gap: 8, padding: 12 } });
