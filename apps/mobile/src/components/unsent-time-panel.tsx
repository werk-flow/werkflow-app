import { deletionScope, type ClockDeviceView } from '@werkflow/domain/time-outbox';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  chainLabel,
  chainReason,
  chainStatus,
  chainSteps,
  CORRECT_ON_WEB,
  DELETE,
  deletionQuestion,
  eventLabel,
  eventTime,
  SEND_AGAIN,
  SEND_NOW,
  STORAGE_FAILED,
  UNSENT_TITLE,
} from '@/clock-messages';
import { confirmDeletion } from '@/components/questions';
import { RetryBanner } from '@/components/retry-banner';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { StatusPill } from '@/components/ui/status-pill';
import { Heading, Text } from '@/components/ui/text';
import { openTimeOnWeb } from '@/components/web-pages';
import {
  deleteUnsentTime,
  resendUnsentTime,
  retryClock,
  sendUnsentTime,
  useClock,
  useUnsentTime,
} from '@/session/phone-session';

/** The state family of what a chain waits for. */
export const CHAIN_PILLS = {
  pending: 'waiting',
  failed: 'problem',
  conflict: 'conflict',
  correction: 'waiting',
  unreadable: 'problem',
} as const;

type Action = 'send' | 'resend' | 'delete';

/** Every unsent time with its state, what happens to it, and what its person can do about a stop. */
function Chain({ view, outdated }: { view: ClockDeviceView; outdated: boolean }) {
  const [running, setRunning] = useState<Action | null>(null);
  const [failed, setFailed] = useState(false);
  const status = chainStatus(view);
  // Beside a stopped chain the clock shows the server's own state.
  const { state } = useClock().shown;
  const confirmed = view.status === 'stopped' ? state : null;
  const steps = chainSteps(view, confirmed);

  /** One action at a time. `task` answers whether the phone's store did it. */
  const run = async (action: Action, task: () => Promise<boolean>) => {
    setRunning(action);
    setFailed(false);
    setFailed(!(await task()));
    setRunning(null);
  };
  const send = () => run('send', () => sendUnsentTime().then(() => true));
  const resend = () => run('resend', resendUnsentTime);
  // The question shows exactly what goes. A time tapped while it is open is not deleted.
  const remove = async () => {
    const events = deletionScope(view);
    if (await confirmDeletion(deletionQuestion({ ...view, events }, confirmed)))
      await run('delete', () => deleteUnsentTime(events));
  };

  return (
    <View className="rounded-lg border border-border bg-card" style={styles.panel}>
      <View style={styles.title}>
        <Heading size="section">{UNSENT_TITLE}</Heading>
        <StatusPill state={CHAIN_PILLS[status]} label={chainLabel(view, outdated)} />
      </View>
      <Text tone="quiet">{chainReason(view, outdated)}</Text>
      {steps && <Text tone="quiet">{steps.intro}</Text>}
      {steps?.steps.map((step, index) => (
        <View key={step} style={styles.step}>
          <Text tone="quiet">{`${index + 1}.`}</Text>
          <View style={styles.words}>
            <Text tone="quiet">{step}</Text>
          </View>
        </View>
      ))}
      <View className="rounded-md border border-border">
        {view.events.map((event, index) => (
          <View
            key={event.operationId}
            accessible
            className={index > 0 ? 'border-t border-border' : ''}
            style={styles.event}
          >
            <Text weight="medium">{eventLabel(event)}</Text>
            <Text tone="quiet">{eventTime(event)}</Text>
          </View>
        ))}
      </View>
      {failed && <Banner tone="error" message={STORAGE_FAILED} />}
      {(status !== 'pending' || !outdated) && (
        <View style={styles.actions}>
          {status === 'pending' && !outdated && (
            <Button variant="outline" label={SEND_NOW} busy={running !== null} onPress={() => void send()} />
          )}
          {status === 'failed' && !outdated && (
            <Button
              variant="outline"
              label={SEND_AGAIN}
              busy={running !== null}
              onPress={() => void resend()}
            />
          )}
          {status !== 'pending' && status !== 'unreadable' && (
            <Button variant="link" label={CORRECT_ON_WEB} onPress={openTimeOnWeb} />
          )}
          {status !== 'pending' && (
            <Button variant="danger" label={DELETE} busy={running !== null} onPress={() => void remove()} />
          )}
        </View>
      )}
    </View>
  );
}

/**
 * What the phone holds unsent. Nothing while it holds none for the signed-in person. `outdated`: the
 * server no longer answers this app, so no step that sends is offered.
 */
export function UnsentTimePanel({ outdated = false }: { outdated?: boolean }) {
  const { view, failed } = useUnsentTime();
  if (view) return <Chain view={view} outdated={outdated} />;
  return failed ? <RetryBanner tone="error" message={STORAGE_FAILED} retry={retryClock} /> : null;
}

const styles = StyleSheet.create({
  panel: { gap: 12, padding: 12 },
  title: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  step: { flexDirection: 'row', gap: 8 },
  words: { flex: 1 },
  event: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
