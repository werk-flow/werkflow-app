import { StyleSheet, View } from 'react-native';
import { IconButton } from '@/components/ui/icon-button';
import { Text } from '@/components/ui/text';

/** A labelled day that moves one day at a time, so nobody types a date and none is impossible. */
export function DayField({
  label,
  value,
  busy,
  onStep,
}: {
  label: string;
  /** The day in words. */
  value: string;
  /** The day is being saved, so it stands still. */
  busy: boolean;
  onStep: (days: 1 | -1) => void;
}) {
  return (
    <View style={styles.field}>
      <Text weight="medium">{label}</Text>
      <View className="rounded-md border border-input bg-background" style={styles.box}>
        <IconButton symbol="chevron-left" label="Vorheriger Tag" busy={busy} onPress={() => onStep(-1)} />
        <View accessible accessibilityLiveRegion="polite" style={styles.value}>
          <Text align="center">{value}</Text>
        </View>
        <IconButton symbol="chevron-right" label="Nächster Tag" busy={busy} onPress={() => onStep(1)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  box: { flexDirection: 'row', alignItems: 'center' },
  value: { flex: 1 },
});
