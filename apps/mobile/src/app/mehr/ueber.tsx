import { FIELD_SYNC_OPERATIONS_PATH } from '@werkflow/contracts/operations';
import { z } from '@werkflow/contracts/zod';
import Constants from 'expo-constants';
import { View } from 'react-native';
import { Screen } from '@/components/ui/screen';
import { Heading, Text } from '@/components/ui/text';
import { APP_VARIANTS, appVariantNamed, type AppVariant } from '@/variant';

const VARIANT_LABELS: Record<AppVariant, string> = {
  development: 'Entwicklung',
  staging: 'Staging',
  production: 'Produktion',
};

// app.config.ts writes the variant into the app's embedded configuration.
const embeddedSchema = z.object({ variant: z.string() });

/** Which build this is and which WerkFlow server it talks to. */
export default function UeberScreen() {
  const variant = appVariantNamed(embeddedSchema.parse(Constants.expoConfig?.extra).variant);
  const rows: [string, string][] = [
    ['Version', Constants.expoConfig?.version ?? 'unbekannt'],
    ['Variante', VARIANT_LABELS[variant]],
    ['Server', new URL(FIELD_SYNC_OPERATIONS_PATH, APP_VARIANTS[variant].backendUrl).href],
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
