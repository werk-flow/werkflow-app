import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';

const TONES = {
  info: { box: 'border-info-line bg-info-soft', symbol: 'info', text: 'info', role: 'info-soft-foreground' },
  error: {
    box: 'border-destructive-line bg-destructive-soft',
    symbol: 'circle-alert',
    text: 'danger',
    role: 'destructive-soft-foreground',
  },
} as const;

/** A message about the whole screen, with the one step that can help if there is one. It stays until its cause is gone. */
export function Banner({
  tone,
  message,
  action,
}: {
  tone: keyof typeof TONES;
  message: string;
  action?: { label: string; busy: boolean; onPress: () => void };
}) {
  const { box, symbol, text, role } = TONES[tone];
  return (
    <View className={`rounded-lg border ${box}`} style={styles.banner}>
      <View style={styles.said}>
        <Icon symbol={symbol} size={20} role={role} />
        <View style={styles.message}>
          <Text tone={text}>{message}</Text>
        </View>
      </View>
      {action && (
        <View style={styles.action}>
          <Button variant="outline" {...action} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // The step stands beside a short message, so it takes little of a small screen, and below a long one.
  banner: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    padding: 12,
  },
  said: { flexDirection: 'row', gap: 8, maxWidth: '100%' },
  message: { flexShrink: 1 },
  action: { maxWidth: '100%' },
});
