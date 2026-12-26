import { useRouter } from 'expo-router';
import { questionsBefore } from '@/components/questions';
import { useSignOut } from '@/components/sign-out';
import { DangerRow, ListRow } from '@/components/ui/list-row';
import { Screen } from '@/components/ui/screen';
import { ACCOUNT_TITLE, ENTRIES_TITLE } from '@/own-time-messages';
import { signOutHere } from '@/session/phone-session';

export default function MehrScreen() {
  const router = useRouter();
  const { busy, run } = useSignOut(() => signOutHere(questionsBefore('signOut')));
  return (
    <Screen testID="screen-mehr">
      <ListRow label={ENTRIES_TITLE} onPress={() => router.push('/mehr/zeiteintraege')} />
      <ListRow label={ACCOUNT_TITLE} onPress={() => router.push('/mehr/zeitkonto')} />
      <ListRow label="Profil" onPress={() => router.push('/mehr/profil')} />
      <ListRow label="Über WerkFlow" onPress={() => router.push('/mehr/ueber')} />
      <DangerRow label="Abmelden" symbol="log-out" busy={busy} onPress={() => void run()} />
    </Screen>
  );
}
