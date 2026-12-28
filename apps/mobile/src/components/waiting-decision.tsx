import { CompareButton } from '@/components/compare-button';
import { canCompare } from '@/customer-decisions/rules';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { STORAGE_FAILED } from '@/clock-messages';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import {
  DECISION_LOST,
  decisionLine,
  decisionStop,
  RENEW_HINT,
  RESEND_DECISION,
  WAITING_HERE,
} from '@/decision-messages';
import { titleOf } from '@/report-messages';
import type { ReportsState } from '@/reports/reports';
import { resendReport } from '@/session/phone-session';

/** The report has arrived. Renew only the saved decision, without collecting another signature. */
export function WaitingDecision({
  decision,
  gone = false,
}: {
  decision: ReportsState['waiting'][number];
  gone?: boolean;
}) {
  const { title, answer, reportId, canResend } = decision;
  const stopped = decisionStop(decision);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const renew = async () => {
    setState('busy');
    setState((await resendReport(reportId)) ? 'idle' : 'failed');
  };
  // A lost job hides the customer's answer before the server refuses the decision itself.
  if (gone || decision.refusal === 'forbidden') return <Text tone="danger">{DECISION_LOST}</Text>;
  return (
    <View style={styles.words}>
      <Text weight="medium">{titleOf(title)}</Text>
      <Text>{decisionLine(answer)}</Text>
      <Text tone={stopped ? 'danger' : 'quiet'}>{canResend ? RENEW_HINT : (stopped ?? WAITING_HERE)}</Text>
      {canCompare(decision.refusal) && <CompareButton reportId={reportId} title={titleOf(title)} />}
      {state === 'failed' && canResend && <Banner tone="error" message={STORAGE_FAILED} />}
      {canResend && (
        <Button
          variant="outline"
          label={RESEND_DECISION}
          spoken={`${RESEND_DECISION}, ${titleOf(title)}`}
          busy={state === 'busy'}
          onPress={() => void renew()}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ words: { gap: 4 } });
