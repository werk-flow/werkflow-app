import { StyleSheet, View } from 'react-native';
import { questionsBefore } from '@/components/questions';
import { useSignOut } from '@/components/sign-out';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { signOutHere } from '@/session/phone-session';

/** Before a shared phone changes hands: what happens now and what the next person needs. */
export default function UebergebenScreen() {
  const { busy, signOut } = useSignOut(() => signOutHere(questionsBefore('handOver')));
  return (
    <Screen testID="screen-uebergeben">
      <View style={styles.page}>
        <Text>
          Du wirst auf diesem Gerät abgemeldet. Die nächste Person braucht Netz, um sich mit ihrem eigenen
          Konto anzumelden.
        </Text>
        <Button label="Gerät übergeben" busy={busy} onPress={() => void signOut()} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ page: { gap: 24, padding: 16 } });
