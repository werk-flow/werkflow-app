import { StyleSheet, View } from 'react-native';
import { askBeforeLeaving } from '@/components/questions';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { signOutHere } from '@/session/phone-session';

/** Before a shared phone changes hands: what happens now and what the next person needs. */
export default function UebergebenScreen() {
  return (
    <Screen testID="screen-uebergeben">
      <View style={styles.page}>
        <Text>
          Du wirst auf diesem Gerät abgemeldet. Die nächste Person braucht Netz, um sich mit ihrem eigenen
          Konto anzumelden.
        </Text>
        <Button label="Gerät übergeben" onPress={() => void signOutHere(askBeforeLeaving('handOver'))} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ page: { gap: 24, padding: 16 } });
