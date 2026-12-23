import { FIELD_SYNC_OPERATIONS_PATH } from '@werkflow/contracts/operations';
import { z } from '@werkflow/contracts/zod';
import Constants from 'expo-constants';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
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
    <ScrollView
      testID="screen-ueber"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <Text accessibilityRole="header" className="text-foreground" style={styles.title}>
        WerkFlow
      </Text>
      {rows.map(([label, value]) => (
        <View key={label} style={styles.row}>
          <Text className="text-muted-foreground" style={styles.label}>
            {label}
          </Text>
          <Text selectable className="text-foreground" style={styles.value}>
            {value}
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  title: { fontSize: 28, fontWeight: '700' },
  row: { gap: 2 },
  label: { fontSize: 13 },
  value: { fontSize: 17 },
});
