import { View } from 'react-native';
import { Screen } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';

/** A root destination before its feature arrives: one sentence on what will be here. */
export function Placeholder({ text, testID }: { text: string; testID: string }) {
  return (
    <Screen testID={testID}>
      <View className="p-4">
        <Text>{text}</Text>
      </View>
    </Screen>
  );
}
