import type { ConfigContext, ExpoConfig } from 'expo/config';
import { APP_VARIANTS, appVariantNamed } from './src/variant.ts';

// The app's native configuration. `android/` and `ios/` are generated from this file and its
// config plugins by `expo prebuild` and never committed (decision 0013).
export default function appConfig({ config }: ConfigContext): ExpoConfig {
  const variant = appVariantNamed(process.env.APP_VARIANT);
  if (variant) throw new Error('Throwaway: a config that cannot be read');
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
      './plugins/with-label-proof.js',
      // Without its generated `exp+<slug>` scheme the development client opens through each
      // variant's own scheme, so two installed variants never answer the same link.
      ['expo-dev-client', { addGeneratedScheme: false }],
    ],
    experiments: { typedRoutes: true },
    // Over-the-air updates arrive with the release lanes (werk-flow/werkflow-planning#705).
    updates: { enabled: false },
    extra: { variant },
  };
}
