import { StyleSheet, View } from 'react-native';
import { Icon } from '@/components/ui/icon';

/** A ticked or an open box to read, not to tap. The row it stands in says the state in words. */
export function CheckMark({ checked }: { checked: boolean }) {
  return (
    <View
      className={`rounded-xs border ${checked ? 'border-control bg-control' : 'border-input bg-background'}`}
      style={styles.box}
    >
      {checked && <Icon symbol="check" size={16} role="control-mark" />}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center' },
});
