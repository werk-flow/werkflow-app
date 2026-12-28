import { StyleSheet, View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import type { NoAnswer } from '@/session/auth';

/** When the server confirmed what the screen shows, and whether it is only the phone's for now. */
export function AgeLine({ noAnswer, age }: { noAnswer: NoAnswer | null; age: string }) {
  return (
    <View style={styles.age}>
      {noAnswer === 'offline' && <Icon symbol="wifi-off" size={16} role="muted-foreground" />}
      <View style={styles.words}>
        <Text size="button" tone="quiet">
          {age}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  age: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  words: { flexShrink: 1 },
});
