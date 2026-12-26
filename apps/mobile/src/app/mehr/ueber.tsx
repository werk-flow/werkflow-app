import { FIELD_SYNC_OPERATIONS_PATH } from '@werkflow/contracts/operations';
import { nativeApplicationVersion, nativeBuildVersion } from 'expo-application';
import { isEnabled, runtimeVersion, updateId } from 'expo-updates';
import { View } from 'react-native';
import { Facts } from '@/components/facts';
import { Screen } from '@/components/ui/screen';
import { Heading } from '@/components/ui/text';
import { EMBEDDED_VARIANT } from '@/embedded-variant';
import { APP_VARIANTS, type AppVariant } from '@/variant';

const VARIANT_LABELS: Record<AppVariant, string> = {
  development: 'Entwicklung',
  staging: 'Staging',
  production: 'Produktion',
  test: 'Test',
};

/** Which build this is and which WerkFlow server it talks to. */
export default function UeberScreen() {
  const rows: [string, string][] = [
    ['Version', nativeApplicationVersion ?? 'unbekannt'],
    ['Build-Nummer', nativeBuildVersion ?? 'unbekannt'],
    ['Variante', VARIANT_LABELS[EMBEDDED_VARIANT]],
    ['Update-ID', updateId ?? (isEnabled ? 'unbekannt' : 'Updates deaktiviert')],
    ['Laufzeitversion', runtimeVersion || 'unbekannt'],
    ['Server', new URL(FIELD_SYNC_OPERATIONS_PATH, APP_VARIANTS[EMBEDDED_VARIANT].backendUrl).href],
  ];
  return (
    <Screen testID="screen-ueber">
      <View className="gap-4 p-4">
        <Heading size="page">WerkFlow</Heading>
        <Facts rows={rows} />
      </View>
    </Screen>
  );
}
