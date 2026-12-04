import { Link, useTheme } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, Text } from 'react-native';

export default function MehrScreen() {
  const { colors } = useTheme();
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic">
      <Link href="/mehr/ueber" asChild>
        <Pressable
          accessibilityRole="button"
          android_ripple={{ color: colors.border }}
          style={({ pressed }) => [
            styles.row,
            { backgroundColor: colors.card },
            Platform.OS === 'ios' && pressed && { backgroundColor: colors.border },
          ]}
        >
          <Text style={[styles.label, { color: colors.text }]}>Über WerkFlow</Text>
        </Pressable>
      </Link>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16 },
  label: { fontSize: 17 },
});
