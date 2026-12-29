import { Pressable, StyleSheet } from 'react-native';
import { Icon, type SymbolName } from '@/components/ui/icon';

/** A button that shows only a symbol. A screen reader says its label. While it is `busy` it is dimmed, and no tap counts. */
export function IconButton({
  symbol,
  label,
  outlined = false,
  busy = false,
  onPress,
}: {
  symbol: SymbolName;
  label: string;
  /** With a line around it, where it stands beside a field. */
  outlined?: boolean;
  busy?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      className={`rounded-md active:bg-muted ${outlined ? 'border border-input bg-background' : ''} ${busy ? 'opacity-50' : ''}`}
      style={styles.button}
    >
      <Icon symbol={symbol} size={20} role="foreground" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
});
