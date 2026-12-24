import { FIELD_SYNC_OPERATIONS_PATH } from '@werkflow/contracts/operations';
import Constants from 'expo-constants';
import { View } from 'react-native';
import { Screen } from '@/components/ui/screen';
import { Heading, Text } from '@/components/ui/text';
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
    ['Version', Constants.expoConfig?.version ?? 'unbekannt'],
    ['Variante', VARIANT_LABELS[EMBEDDED_VARIANT]],
    ['Server', new URL(FIELD_SYNC_OPERATIONS_PATH, APP_VARIANTS[EMBEDDED_VARIANT].backendUrl).href],
  ];
  return (
    <Screen testID="screen-ueber">
      <View className="gap-4 p-4">
        <Heading size="page">WerkFlow</Heading>
        {rows.map(([label, value]) => (
          <View key={label} className="gap-0.5">
            <Text size="hint" tone="quiet">
              {label}
            </Text>
            <Text selectable>{value}</Text>
          </View>
        ))}
      </View>
    </Screen>
  );
}
