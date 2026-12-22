import { StyleSheet, Text } from 'react-native';
import { Screen } from '@/components/screen';

/** A root destination before its feature arrives: one sentence on what will be here. */
export function Placeholder({ text, testID }: { text: string; testID: string }) {
  return (
    <Screen testID={testID}>
      <Text className="font-sans text-foreground" style={styles.text}>
        {text}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  text: { fontSize: 17, padding: 16 },
});
