import type { ClockDeviceView } from '@werkflow/domain/time-outbox';
import { chainIsOnlyNotes } from '@werkflow/domain/time-outbox';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  CHAIN_LABELS,
  chainReason,
  chainStatus,
  DELETE,
  deletionQuestion,
  eventLabel,
  eventTime,
  NOTE_STEPS,
  SEND_AGAIN,
  SEND_NOW,
  STORAGE_FAILED,
  UNSENT_TITLE,
} from '@/clock-messages';
import { confirmDeletion } from '@/components/questions';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { StatusPill } from '@/components/ui/status-pill';
import { Heading, Text } from '@/components/ui/text';
import { deleteUnsentTime, resendUnsentTime, sendUnsentTime, useUnsentTime } from '@/session/phone-session';

const PILLS = {
  pending: 'waiting',
  failed: 'problem',
  conflict: 'conflict',
  correction: 'waiting',
  unreadable: 'problem',
} as const;

type Action = 'send' | 'resend' | 'delete';

/** Every unsent time with its state, what happens to it, and what its person can do about a stop. */
function Chain({ view }: { view: ClockDeviceView }) {
  const [running, setRunning] = useState<Action | null>(null);
  const [failed, setFailed] = useState(false);
  const status = chainStatus(view);

  /** One action at a time. `task` answers whether the phone's store did it. */
  const run = async (action: Action, task: () => Promise<boolean>) => {
    setRunning(action);
    setFailed(false);
    setFailed(!(await task()));
    setRunning(null);
  };
  const send = () => run('send', () => sendUnsentTime().then(() => true));
  const resend = () => run('resend', resendUnsentTime);
  // `view` is what the question shows. A time tapped while it is open is not deleted.
  const remove = async () => {
    if (await confirmDeletion(deletionQuestion(view)))
      await run('delete', () => deleteUnsentTime(view.events));
  };

  return (
    <View className="rounded-lg border border-border bg-card" style={styles.panel}>
      <View style={styles.title}>
        <Heading size="section">{UNSENT_TITLE}</Heading>
        <StatusPill state={PILLS[status]} label={CHAIN_LABELS[status]} />
      </View>
      <Text tone="quiet">{chainReason(view)}</Text>
      {chainIsOnlyNotes(view) &&
        NOTE_STEPS.map((step, index) => (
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
      <View style={styles.actions}>
        {status === 'pending' && (
          <Button variant="outline" label={SEND_NOW} busy={running !== null} onPress={() => void send()} />
        )}
        {status === 'failed' && (
          <Button
            variant="outline"
            label={SEND_AGAIN}
            busy={running !== null}
            onPress={() => void resend()}
          />
        )}
        {status !== 'pending' && (
          <Button variant="danger" label={DELETE} busy={running !== null} onPress={() => void remove()} />
        )}
      </View>
    </View>
  );
}

/** The clock's section for what the phone holds unsent. Nothing while it holds none for the signed-in person. */
export function UnsentTimePanel() {
  const { view, failed } = useUnsentTime();
  if (view) return <Chain view={view} />;
  return failed ? <Banner tone="error" message={STORAGE_FAILED} /> : null;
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
