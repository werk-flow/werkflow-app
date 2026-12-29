import { StyleSheet, View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';

/** The web's state families (components/auftraege/status-classes.ts), each with its symbol and colour. */
const STATES = {
  working: { box: 'bg-ongoing-soft', symbol: 'activity', role: 'ongoing-soft-foreground', tone: 'running' },
  travelling: { box: 'bg-ongoing-soft', symbol: 'route', role: 'ongoing-soft-foreground', tone: 'running' },
  paused: { box: 'bg-warning-soft', symbol: 'coffee', role: 'warning-soft-foreground', tone: 'waiting' },
  open: { box: 'bg-neutral-soft', symbol: 'circle-dashed', role: 'neutral-soft-foreground', tone: 'open' },
  parked: { box: 'bg-parked-soft', symbol: 'circle-parking', role: 'parked-soft-foreground', tone: 'parked' },
  /** Known only as a word: no symbol claims more. */
  quiet: { box: 'bg-neutral-soft', symbol: null, role: 'neutral-soft-foreground', tone: 'open' },
  waiting: { box: 'bg-warning-soft', symbol: 'hourglass', role: 'warning-soft-foreground', tone: 'waiting' },
  done: { box: 'bg-success-soft', symbol: 'check', role: 'success-soft-foreground', tone: 'done' },
  problem: {
    box: 'bg-destructive-soft',
    symbol: 'circle-x',
    role: 'destructive-soft-foreground',
    tone: 'problem',
  },
  conflict: {
    box: 'bg-destructive-soft',
    symbol: 'triangle-alert',
    role: 'destructive-soft-foreground',
    tone: 'problem',
  },
  offline: { box: 'bg-muted', symbol: 'wifi-off', role: 'muted-foreground', tone: 'quiet' },
  sending: { box: 'bg-muted', symbol: 'cloud-upload', role: 'muted-foreground', tone: 'quiet' },
} as const;

export type PillState = keyof typeof STATES;

/** A state in a word, with its family's symbol and colour. A label its place has no room for wraps. */
export function StatusPill({ state, label }: { state: PillState; label: string }) {
  const { box, symbol, role, tone } = STATES[state];
  return (
    <View className={`rounded-sm ${box}`} style={styles.pill}>
      {symbol && (
        <View aria-hidden style={styles.symbol}>
          <Icon symbol={symbol} size={13} role={role} />
          {/* As high as one line at every text size, so the symbol stands beside the first. */}
          <Text size="hint">{'\u200b'}</Text>
        </View>
      )}
      <View style={styles.label}>
        <Text size="hint" weight="semibold" tone={tone}>
          {label}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flexShrink: 1,
    maxWidth: '100%',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  symbol: { flexDirection: 'row', alignItems: 'center' },
  label: { flexShrink: 1 },
});
