import { useTheme } from 'expo-router';
import { ScrollView, StyleSheet, Text } from 'react-native';

/** A root destination before its feature arrives: one sentence on what will be here. */
export function Placeholder({ text, testID }: { text: string; testID: string }) {
  const { colors } = useTheme();
  return (
    <ScrollView
      testID={testID}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.text, { color: colors.text }]}>{text}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16 },
  text: { fontSize: 17 },
});
