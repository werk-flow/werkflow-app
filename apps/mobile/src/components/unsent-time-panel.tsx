import { deletionScope, type ClockDeviceView } from '@werkflow/domain/time-outbox';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  CHANGE_PENDING,
  chainPill,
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
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { StatusPill } from '@/components/ui/status-pill';
import { Heading, Text } from '@/components/ui/text';
import { openTimeOnWeb } from '@/components/web-pages';
import type { UnsentTimeState } from '@/outbox/unsent-time';
import {
  deleteUnsentTime,
  resendUnsentTime,
  sendUnsentTime,
  useClock,
  useUnsentTime,
} from '@/session/phone-session';

/** The state family of what a chain waits for. */
const PILLS = {
  pending: 'waiting',
  sending: 'sending',
  failed: 'problem',
  conflict: 'conflict',
  correction: 'waiting',
  unreadable: 'problem',
} as const;

type Action = 'send' | 'resend' | 'delete';

type ChainState = { view: ClockDeviceView; change: UnsentTimeState['change']; outdated: boolean };

/** What the unsent time waits for, in a word. The time card on „Heute“ shows the same one. */
export function ChainPill({ view, change, outdated }: ChainState) {
  const { shown } = useClock();
  if (change === 'pending') return <StatusPill state="waiting" label={CHANGE_PENDING} />;
  const { state, label } = chainPill(view, shown, outdated);
  return <StatusPill state={PILLS[state]} label={label} />;
}

/** Every unsent time with its state, what happens to it, and what its person can do about a stop. */
function Chain({ view, change, outdated }: ChainState) {
  const [running, setRunning] = useState<Action | null>(null);
  const [failed, setFailed] = useState(false);
  const [webError, setWebError] = useState<string | null>(null);
  const pending = change === 'pending';
  const busy = running !== null || pending;
  const status = chainStatus(view);
  const canCorrect = status !== 'pending' && status !== 'unreadable';
  const { confirmed } = useClock();
  const steps = pending ? null : chainSteps(view, confirmed);

  /** One action at a time. `task` answers whether the phone's store did it. */
  const run = async (action: Action, task: () => Promise<boolean | 'pending'>) => {
    setRunning(action);
    setFailed(false);
    setFailed((await task()) === false);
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
        <ChainPill view={view} change={change} outdated={outdated} />
      </View>
      {!pending && <Text tone="quiet">{chainReason(view, outdated)}</Text>}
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
      {(failed || change === 'failed') && <Banner tone="error" message={STORAGE_FAILED} />}
      {canCorrect && webError && <Banner tone="error" message={webError} />}
      {(status !== 'pending' || !outdated) && (
        <View style={styles.actions}>
          {status === 'pending' && (
            <Button variant="outline" label={SEND_NOW} busy={busy} onPress={() => void send()} />
          )}
          {status === 'failed' && !outdated && (
            <Button variant="outline" label={SEND_AGAIN} busy={busy} onPress={() => void resend()} />
          )}
          {canCorrect && (
            <Button
              variant="link"
              label={CORRECT_ON_WEB}
              busy={busy}
              onPress={() => void openTimeOnWeb().then(setWebError)}
            />
          )}
          {status !== 'pending' && (
            <Button variant="danger" label={DELETE} busy={busy} onPress={() => void remove()} />
          )}
        </View>
      )}
    </View>
  );
}

/** The clock's section for what the phone holds unsent. Nothing while it holds none for the signed-in person. */
export function UnsentTimePanel({ outdated = false }: { outdated?: boolean }) {
  const { view, change } = useUnsentTime();
  return view && <Chain view={view} change={change} outdated={outdated} />;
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
