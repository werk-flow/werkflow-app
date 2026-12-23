import { Pressable, StyleSheet } from 'react-native';
import { Icon, type SymbolName } from '@/components/ui/icon';

/** A button that shows only a symbol. A screen reader says its label. */
export function IconButton({
  symbol,
  label,
  onPress,
}: {
  symbol: SymbolName;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      className="rounded-md active:bg-muted"
      style={styles.button}
    >
      <Icon symbol={symbol} size={20} role="foreground" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
});
