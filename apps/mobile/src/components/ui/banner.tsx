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
      <Icon symbol={symbol} size={20} role={role} />
      <View style={styles.content}>
        <Text tone={text}>{message}</Text>
        {action && <Button variant="outline" {...action} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  content: { flex: 1, alignItems: 'flex-start', gap: 8 },
});
