import { useRouter } from 'expo-router';
import { askBeforeLeaving } from '@/components/questions';
import { DangerRow, ListRow } from '@/components/ui/list-row';
import { Screen } from '@/components/ui/screen';
import { signOutHere } from '@/session/phone-session';

export default function MehrScreen() {
  const router = useRouter();
  return (
    <Screen testID="screen-mehr">
      <ListRow label="Profil" onPress={() => router.push('/mehr/profil')} />
      <ListRow label="Über WerkFlow" onPress={() => router.push('/mehr/ueber')} />
      <DangerRow
        label="Abmelden"
        symbol="log-out"
        onPress={() => void signOutHere(askBeforeLeaving('signOut'))}
      />
    </Screen>
  );
}
