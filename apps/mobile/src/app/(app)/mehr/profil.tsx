import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Facts } from '@/components/facts';
import { LegalLinks } from '@/components/legal-links';
import { ListRow } from '@/components/ui/list-row';
import { Screen } from '@/components/ui/screen';
import { openPage } from '@/components/ways-out';
import { EMBEDDED_VARIANT } from '@/embedded-variant';
import { useMe } from '@/session/phone-session';
import { APP_VARIANTS } from '@/variant';

const ACCOUNT_URL = new URL('/einstellungen/konto-sicherheit', APP_VARIANTS[EMBEDDED_VARIANT].webUrl).href;

/** Who is signed in on this phone and for which organization. Until the server said so, the header says why. */
export default function ProfilScreen() {
  const router = useRouter();
  const me = useMe();
  const facts: [string, string][] = [];
  if (me) facts.push(['Name', me.name ?? 'Benutzerkonto']);
  for (const { organizationId, name } of me?.memberships ?? [])
    if (organizationId === me?.organizationId) facts.push(['Organisation', name]);
  return (
    <Screen testID="screen-profil">
      {facts.length > 0 && (
        <View className="p-4">
          <Facts rows={facts} />
        </View>
      )}
      {me && me.memberships.length > 1 && (
        <ListRow label="Organisation wählen" onPress={() => router.push('/mehr/organisation')} />
      )}
      <ListRow label="Gerät übergeben" onPress={() => router.push('/mehr/uebergeben')} />
      <ListRow label="Konto löschen (im Browser)" onPress={() => openPage(ACCOUNT_URL)} />
      <LegalLinks />
    </Screen>
  );
}
