// The builds of the app (decision 0013, "Two apps"). One table decides each variant's application id,
// name and addresses, so no environment value can point a build at another server. Every value here is
// public and ships in the app. `test` is the app of the device flows: it knows only the stand-in
// server on its own machine (e2e/stand-in.ts).

import type { AppPlatform } from '@werkflow/contracts/app-headers';
import { PRODUCTION_SUPABASE } from '../../../scripts/phone-production.ts';

const DEV_BACKEND = 'https://werkflow-app-git-main-werkflows-projects.vercel.app';
const PRODUCTION_BACKEND = 'https://app.werk-flow.app';
const DEV_SUPABASE = 'https://mbkkzuqjbdvzelqvuzcn.supabase.co';
const DEV_KEY = 'sb_publishable_y5EiQLe5B8oveFb31hIp3w_CrOEUznh';
const STAND_IN = 'http://localhost:4698';

/** Neither store lists the app yet (werk-flow/werkflow-planning#705), so no button may lead there. */
const NO_STORE_PAGES = { android: null, ios: null };

type Variant = {
  applicationId: string;
  name: string;
  backendUrl: string;
  webUrl: string;
  supabaseUrl: string;
  publishableKey: string;
  /** The app's own page in each phone's store, where an update is offered; null while it has none. */
  storePages: Record<AppPlatform, string | null>;
};

export const APP_VARIANTS = {
  development: {
    applicationId: 'app.werkflow.mobile.dev',
    name: 'WerkFlow Dev',
    backendUrl: DEV_BACKEND,
    webUrl: DEV_BACKEND,
    supabaseUrl: DEV_SUPABASE,
    publishableKey: DEV_KEY,
    storePages: NO_STORE_PAGES,
  },
  staging: {
    applicationId: 'app.werkflow.mobile.staging',
    name: 'WerkFlow Staging',
    backendUrl: 'https://werkflow-staging-app.vercel.app',
    webUrl: DEV_BACKEND,
    supabaseUrl: DEV_SUPABASE,
    publishableKey: DEV_KEY,
    storePages: NO_STORE_PAGES,
  },
  production: {
    applicationId: 'app.werkflow.mobile',
    name: 'WerkFlow',
    backendUrl: PRODUCTION_BACKEND,
    webUrl: PRODUCTION_BACKEND,
    supabaseUrl: PRODUCTION_SUPABASE,
    publishableKey: 'sb_publishable_MO7BJiAnPfDYjfQ_a4lS2w_OgeZc9mX',
    storePages: NO_STORE_PAGES,
  },
  test: {
    applicationId: 'app.werkflow.mobile.test',
    name: 'WerkFlow Test',
    backendUrl: STAND_IN,
    webUrl: STAND_IN,
    supabaseUrl: STAND_IN,
    publishableKey: 'sb_publishable_StandIn',
    // As it will be first: Android has its page, the iPhone none, so the flows show both.
    storePages: { android: `${STAND_IN}/stand-in/store`, ios: null },
  },
} as const satisfies Record<string, Variant>;

export type AppVariant = keyof typeof APP_VARIANTS;

function isAppVariant(name: string): name is AppVariant {
  return Object.hasOwn(APP_VARIANTS, name);
}

/** The variant `APP_VARIANT` names; unset means a development build, a misspelling fails the build. */
export function appVariantNamed(name: string | undefined): AppVariant {
  if (name === undefined || name === '') return 'development';
  if (isAppVariant(name)) return name;
  throw new Error(`APP_VARIANT "${name}" is none of ${Object.keys(APP_VARIANTS).join(', ')}.`);
}

/** Where a variant signs in. A build of one that does not know it yet fails (app.config.ts). */
export function supabaseOf(variant: AppVariant): { url: string; publishableKey: string } {
  const { supabaseUrl: url, publishableKey }: Variant = APP_VARIANTS[variant];
  if (!url || !publishableKey)
    throw new Error(
      `The ${variant} app cannot sign anyone in: enter its Supabase URL and publishable key in apps/mobile/src/variant.ts.`,
    );
  return { url, publishableKey };
}
