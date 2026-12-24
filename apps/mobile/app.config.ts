import type { ConfigContext, ExpoConfig } from 'expo/config';
import { AndroidConfig, withAndroidManifest, withInfoPlist, type ExportedConfig } from 'expo/config-plugins';
import { APP_VARIANTS, appVariantNamed, supabaseOf, type AppVariant } from './src/variant.ts';

/** The store build's number, one for both phones. It only rises (decision 0013). */
const BUILD = 1;

/** One family per font, with the weights the design uses. iOS reads both names from the file. */
const FONTS = [
  { fontFamily: 'Inter', weights: { Regular: 400, Medium: 500, SemiBold: 600 } },
  { fontFamily: 'IBM Plex Sans', weights: { SemiBold: 600 } },
  { fontFamily: 'Barlow Condensed', weights: { Bold: 700 } },
  // The symbols (src/components/ui/icon.tsx).
  { fontFamily: 'lucide', weights: { Regular: 400 } },
];

function fontFiles() {
  const families = FONTS.map(({ fontFamily, weights }) => ({
    fontFamily,
    fontDefinitions: Object.entries(weights).map(([name, weight]) => ({
      path: `./fonts/${fontFamily.replaceAll(' ', '')}-${name}.ttf`,
      weight,
    })),
  }));
  const paths = families.flatMap((family) => family.fontDefinitions.map((definition) => definition.path));
  return { android: { fonts: families }, ios: { fonts: paths } };
}

/**
 * Lets the test app alone talk without TLS. A prebuild that is not clean finds the manifest of the last
 * variant, so any other variant removes the attribute. `false` would meet the debug manifest's own value.
 * @internal
 */
export function allowCleartextForTest(
  application: AndroidConfig.Manifest.ManifestApplication,
  variant: AppVariant,
): void {
  if (variant === 'test') application.$['android:usesCleartextTraffic'] = 'true';
  else delete application.$['android:usesCleartextTraffic'];
}

/**
 * What only a build does, not a step that reads this file: it stops a variant that could not sign
 * anyone in, and lets the test app alone reach its server, on the same machine, without TLS.
 */
function forBuild(config: ExpoConfig, variant: AppVariant): ExportedConfig {
  const checked = withInfoPlist(config, (ios) => {
    supabaseOf(variant);
    return ios;
  });
  return withAndroidManifest(checked, (android) => {
    supabaseOf(variant);
    allowCleartextForTest(AndroidConfig.Manifest.getMainApplicationOrThrow(android.modResults), variant);
    return android;
  });
}

// The app's native configuration. `android/` and `ios/` are generated from this file and its
// config plugins by `expo prebuild` and never committed (decision 0013).
export default function appConfig({ config }: Pick<ConfigContext, 'config'>): ExportedConfig {
  const variant = appVariantNamed(process.env.APP_VARIANT);
  const { applicationId, name } = APP_VARIANTS[variant];
  const app: ExpoConfig = {
    ...config,
    name,
    slug: 'werkflow',
    version: '0.1.0',
    scheme: applicationId,
    orientation: 'portrait',
    userInterfaceStyle: 'automatic',
    ios: { bundleIdentifier: applicationId, buildNumber: String(BUILD), supportsTablet: false },
    // Nothing of the app belongs in a backup: a new phone signs in.
    android: {
      package: applicationId,
      versionCode: BUILD,
      allowBackup: false,
      // expo-secure-store brings the first two for keys behind a face or a finger, expo-network the third,
      // which its code never needs. This app uses none of them.
      blockedPermissions: [
        'android.permission.USE_BIOMETRIC',
        'android.permission.USE_FINGERPRINT',
        'android.permission.ACCESS_WIFI_STATE',
      ],
    },
    plugins: [
      'expo-router',
      // Without its generated `exp+<slug>` scheme the development client opens through each
      // variant's own scheme, so two installed variants never answer the same link.
      ['expo-dev-client', { addGeneratedScheme: false }],
      // The bar's dark colour runs on behind Android's three buttons (src/components/phone-bar.tsx):
      // no veil of the system over it, and light buttons in both themes.
      ['expo-navigation-bar', { enforceContrast: false, style: 'light' }],
      ['expo-font', fontFiles()],
      // The keys of the stored session and the store (src/session/phone-vault.ts, src/store/phone-database.ts). It asks for no face or finger.
      ['expo-secure-store', { faceIDPermission: false }],
      // Pictures for an Arbeitsnachweis (src/photos/phone-picker.ts). The phone's own library picker needs no
      // permission, and no video means no microphone.
      [
        'expo-image-picker',
        {
          photosPermission: false,
          microphonePermission: false,
          // New words (werk-flow/werkflow-planning#703): iOS asks with them.
          cameraPermission:
            'WerkFlow nutzt die Kamera, damit du Fotos für deine Arbeitsnachweise aufnehmen kannst.',
        },
      ],
      // The store is encrypted (src/store/device-store.ts), and it searches no text.
      ['expo-sqlite', { useSQLCipher: true, enableFTS: false }],
    ],
    experiments: { typedRoutes: true },
    // Over-the-air updates arrive with the release lanes (werk-flow/werkflow-planning#705).
    updates: { enabled: false },
    extra: { variant },
  };
  return forBuild(app, variant);
}
