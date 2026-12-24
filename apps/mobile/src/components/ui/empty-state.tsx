import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/text';

/** What stands where rows would be: what is empty, why, and what comes next. */
export function EmptyState({
  title,
  reason,
  nextStep,
}: {
  title: string;
  reason: string;
  /** Null where a banner on the same screen holds the next step. */
  nextStep: string | null;
}) {
  return (
    <View style={styles.box}>
      <Text weight="semibold">{title}</Text>
      <Text tone="quiet">{nextStep ? `${reason} ${nextStep}` : reason}</Text>
    </View>
  );
}

const styles = StyleSheet.create({ box: { gap: 6, paddingVertical: 16 } });
