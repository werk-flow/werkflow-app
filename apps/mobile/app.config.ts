import type { ConfigContext, ExpoConfig } from 'expo/config';
import { APP_VARIANTS, appVariantNamed } from './src/variant.ts';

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

// The app's native configuration. `android/` and `ios/` are generated from this file and its
// config plugins by `expo prebuild` and never committed (decision 0013).
export default function appConfig({ config }: ConfigContext): ExpoConfig {
  const variant = appVariantNamed(process.env.APP_VARIANT);
  const { applicationId, name } = APP_VARIANTS[variant];
  return {
    ...config,
    name,
    slug: 'werkflow',
    version: '0.1.0',
    scheme: applicationId,
    orientation: 'portrait',
    userInterfaceStyle: 'automatic',
    ios: { bundleIdentifier: applicationId, supportsTablet: false },
    android: { package: applicationId },
    plugins: [
      'expo-router',
      // Without its generated `exp+<slug>` scheme the development client opens through each
      // variant's own scheme, so two installed variants never answer the same link.
      ['expo-dev-client', { addGeneratedScheme: false }],
      // The bar's dark colour runs on behind Android's three buttons (src/components/phone-bar.tsx):
      // no veil of the system over it, and light buttons in both themes.
      ['expo-navigation-bar', { enforceContrast: false, style: 'light' }],
      ['expo-font', fontFiles()],
    ],
    experiments: { typedRoutes: true },
    // Over-the-air updates arrive with the release lanes (werk-flow/werkflow-planning#705).
    updates: { enabled: false },
    extra: { variant },
  };
}
