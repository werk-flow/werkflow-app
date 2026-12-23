import { Pressable, StyleSheet, View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';

/** A row that leads to another screen. It spans the screen, so the whole width takes the tap. */
export function ListRow({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="active:bg-muted">
      <View className="border-b border-border" style={styles.row}>
        <View style={styles.label}>
          <Text weight="semibold" tone="link">
            {label}
          </Text>
        </View>
        <Icon symbol="chevron-right" size={20} role="primary-text" />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    paddingVertical: 10,
  },
  label: { flex: 1 },
});
