import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';
import { Screen } from '@/components/screen';
import { useRoleColor } from '@/role-color';

export default function MehrScreen() {
  const ripple = useRoleColor('muted');
  const router = useRouter();
  return (
    <Screen testID="screen-mehr">
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/mehr/ueber')}
        android_ripple={{ color: ripple }}
        className="bg-card ios:active:bg-muted"
        style={styles.row}
      >
        <Text className="font-sans text-foreground" style={styles.label}>
          Über WerkFlow
        </Text>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8 },
  label: { fontSize: 17 },
});
