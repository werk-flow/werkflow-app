import type { ConfigContext, ExpoConfig } from 'expo/config';
import { AndroidConfig, withAndroidManifest, withInfoPlist, type ExportedConfig } from 'expo/config-plugins';
import backgrounds from './assets/launch/backgrounds.json';
import { APP_VARIANTS, appVariantNamed, supabaseOf, type AppVariant } from './src/variant.ts';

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
    const { manifest } = android.modResults;
    // A previous prebuild with the photo picker alone blocked the microphone for the entire app.
    for (const { $ } of manifest['uses-permission'] ?? []) {
      if ($['android:name'] === 'android.permission.RECORD_AUDIO' && $['tools:node'] === 'remove')
        delete $['tools:node'];
    }
    // The speech plugin adds a Google app lookup even for an empty package list. Keep only the
    // service intent, once across prebuilds. The phone chooses its on-device recognizer.
    const queries = manifest.queries ?? [];
    const speechService = 'android.speech.RecognitionService';
    const hasService = queries.some(
      (query) => !query.package && query.intent?.[0]?.action?.[0]?.$['android:name'] === speechService,
    );
    manifest.queries = queries.filter((query) => {
      if (query.package?.[0]?.$['android:name'] !== 'com.google.android.googlequicksearchbox') return true;
      delete query.package;
      return !hasService;
    });
    // Neither permission should exclude phones without the hardware from Google Play.
    const optionalFeatures = [
      'android.hardware.camera',
      'android.hardware.camera.any',
      'android.hardware.camera.autofocus',
      'android.hardware.camera.flash',
      'android.hardware.microphone',
    ];
    manifest['uses-feature'] = [
      ...(manifest['uses-feature'] ?? []).filter(
        (feature) => !optionalFeatures.includes(feature.$['android:name']),
      ),
      ...optionalFeatures.map((name) => ({
        $: { 'android:name': name, 'android:required': 'false' as const },
      })),
    ];
    return android;
  });
}

// The app's native configuration. `android/` and `ios/` are generated from this file and its
// config plugins by `expo prebuild` and never committed (decision 0013).
export default function appConfig({ config }: Pick<ConfigContext, 'config'>): ExportedConfig {
  const variant = appVariantNamed(process.env.APP_VARIANT);
  const raw = process.env.APP_BUILD_NUMBER;
  const buildNumber = Number(raw);
  if (raw !== undefined && (!/^\d+$/.test(raw) || buildNumber < 1 || buildNumber > 2_100_000_000))
    throw new Error('APP_BUILD_NUMBER must be a whole number from 1 to 2,100,000,000.');
  const { applicationId, name } = APP_VARIANTS[variant];
  const projectId = 'bf08a3e9-a3ef-4ce4-bb22-8f9573a9cb79';
  const icon = `./assets/launch/${variant}`;
  const microphonePermission =
    'WerkFlow nutzt das Mikrofon, damit du Texte direkt auf diesem Gerät diktieren kannst.';
  const app: ExpoConfig = {
    ...config,
    name,
    slug: 'werkflow',
    owner: 'werk-flow',
    version: '0.1.0',
    scheme: applicationId,
    orientation: 'portrait',
    icon: `${icon}.png`,
    userInterfaceStyle: 'automatic',
    ios: {
      bundleIdentifier: applicationId,
      supportsTablet: false,
      ...(raw === undefined ? {} : { buildNumber: String(buildNumber) }),
    },
    // Nothing of the app belongs in a backup: a new phone signs in.
    android: {
      package: applicationId,
      adaptiveIcon: {
        foregroundImage: `${icon}-foreground.png`,
        monochromeImage: `${icon}-monochrome.png`,
        backgroundColor: backgrounds.light,
      },
      ...(raw === undefined ? {} : { versionCode: buildNumber }),
      allowBackup: false,
      // expo-secure-store adds biometrics and expo-network declares Wi-Fi access it never uses.
      // Expo's template adds storage (also in expo-file-system), overlays and vibration.
      // The debug manifests declare the performance monitor's overlay separately.
      // expo-application asks Google Play who referred the install; the app never reads that.
      blockedPermissions: [
        'android.permission.USE_BIOMETRIC',
        'android.permission.USE_FINGERPRINT',
        'android.permission.ACCESS_WIFI_STATE',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.SYSTEM_ALERT_WINDOW',
        'android.permission.VIBRATE',
        'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE',
      ],
    },
    plugins: [
      // Its generated list of all routes is no screen of the app and would keep the start screen up.
      ['expo-router', { sitemap: false }],
      [
        'expo-splash-screen',
        {
          image: './assets/launch/splash.png',
          imageWidth: 120,
          backgroundColor: backgrounds.light,
          dark: { backgroundColor: backgrounds.dark },
        },
      ],
      // Without its generated `exp+<slug>` scheme the development client opens through each
      // variant's own scheme, so two installed variants never answer the same link.
      ['expo-dev-client', { addGeneratedScheme: false }],
      // The bar's dark colour runs on behind Android's three buttons (src/components/phone-bar.tsx):
      // no veil of the system over it, and light buttons in both themes.
      ['expo-navigation-bar', { enforceContrast: false, style: 'light' }],
      ['expo-font', fontFiles()],
      // The keys of the stored session and the store (src/session/phone-vault.ts, src/store/phone-database.ts). It asks for no face or finger.
      ['expo-secure-store', { faceIDPermission: false }],
      // The picker only takes photos. Setting microphonePermission to false blocks dictation app-wide.
      [
        'expo-image-picker',
        {
          photosPermission: false,
          microphonePermission,
          // New words (werk-flow/werkflow-planning#703): iOS asks with them.
          cameraPermission:
            'WerkFlow nutzt die Kamera, damit du Fotos für deine Arbeitsnachweise aufnehmen kannst.',
        },
      ],
      [
        'expo-speech-recognition',
        {
          microphonePermission,
          speechRecognitionPermission: 'WerkFlow wandelt dein Diktat direkt auf diesem Gerät in Text um.',
        },
      ],
      // The store is encrypted (src/store/device-store.ts), and it searches no text.
      ['expo-sqlite', { useSQLCipher: true, enableFTS: false }],
    ],
    experiments: { typedRoutes: true },
    runtimeVersion: { policy: 'fingerprint' },
    updates: {
      enabled: variant !== 'development',
      ...(variant === 'staging' || variant === 'production'
        ? { url: `https://u.expo.dev/${projectId}` }
        : {}),
      ...(variant === 'test' ? { url: APP_VARIANTS.test.backendUrl } : {}),
      requestHeaders: { 'expo-channel-name': variant },
    },
    extra: { variant, eas: { projectId } },
  };
  return forBuild(app, variant);
}
