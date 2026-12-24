import { StyleSheet, View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { asOf } from '@/heute-messages';
import type { NoAnswer } from '@/session/auth';

/** When the server confirmed what the screen shows, and whether it is only the phone's for now. */
export function AgeLine({ noAnswer, confirmedAt }: { noAnswer: NoAnswer | null; confirmedAt: string }) {
  return (
    <View style={styles.age}>
      {noAnswer === 'offline' && <Icon symbol="wifi-off" size={16} role="muted-foreground" />}
      <Text size="button" tone="quiet">
        {asOf(noAnswer, confirmedAt)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({ age: { flexDirection: 'row', alignItems: 'center', gap: 8 } });
