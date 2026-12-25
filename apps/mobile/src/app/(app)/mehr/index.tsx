import { useRouter } from 'expo-router';
import { questionsBefore } from '@/components/questions';
import { useSignOut } from '@/components/sign-out';
import { DangerRow, ListRow } from '@/components/ui/list-row';
import { Screen } from '@/components/ui/screen';
import { signOutHere } from '@/session/phone-session';

export default function MehrScreen() {
  const router = useRouter();
  const { busy, signOut } = useSignOut(() => signOutHere(questionsBefore('signOut')));
  return (
    <Screen testID="screen-mehr">
      <ListRow label="Profil" onPress={() => router.push('/mehr/profil')} />
      <ListRow label="Über WerkFlow" onPress={() => router.push('/mehr/ueber')} />
      <DangerRow label="Abmelden" symbol="log-out" busy={busy} onPress={() => void signOut()} />
    </Screen>
  );
}
