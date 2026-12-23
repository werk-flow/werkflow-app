import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { useRoleColor } from '@/role-color';

export default function MehrScreen() {
  const ripple = useRoleColor('muted');
  const router = useRouter();
  return (
    <ScrollView testID="screen-mehr" contentInsetAdjustmentBehavior="automatic">
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/mehr/ueber')}
        android_ripple={{ color: ripple }}
        className="bg-card ios:active:bg-muted"
        style={styles.row}
      >
        <Text className="text-foreground" style={styles.label}>
          Über WerkFlow
        </Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16 },
  label: { fontSize: 17 },
});
