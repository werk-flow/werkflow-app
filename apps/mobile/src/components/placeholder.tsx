import { ScrollView, StyleSheet, Text } from 'react-native';

/** A root destination before its feature arrives: one sentence on what will be here. */
export function Placeholder({ text, testID }: { text: string; testID: string }) {
  return (
    <ScrollView
      testID={testID}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <Text className="text-foreground" style={styles.text}>
        {text}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16 },
  text: { fontSize: 17 },
});
