import { View } from 'react-native';
import { Text } from '@/components/ui/text';

/** Facts to read, each value under its label. A long press selects a value to copy it. */
export function Facts({ rows }: { rows: [label: string, value: string][] }) {
  return (
    <View className="gap-4">
      {rows.map(([label, value]) => (
        <View key={label} className="gap-0.5">
          <Text size="hint" tone="quiet">
            {label}
          </Text>
          <Text selectable>{value}</Text>
        </View>
      ))}
    </View>
  );
}
