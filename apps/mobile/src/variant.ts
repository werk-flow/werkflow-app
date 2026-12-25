// The builds of the app (decision 0013, "Two apps"). One table decides each variant's application id,
// name and backend, so no environment value can point a build at another server. Every value here is
// public and ships in the app. `test` is the app of the device flows: it knows only the stand-in
// server on its own machine (e2e/stand-in.ts).

const DEV_BACKEND = 'https://werkflow-app-git-main-werkflows-projects.vercel.app';
const PRODUCTION_BACKEND = 'https://app.werk-flow.app';
const DEV_SUPABASE = 'https://mbkkzuqjbdvzelqvuzcn.supabase.co';
const STAND_IN = 'http://localhost:4698';

type Variant = {
  applicationId: string;
  name: string;
  backendUrl: string;
  supabaseUrl: string | null;
  /** Public by design, but not entered yet where it is null (werk-flow/werkflow-planning#705). */
  publishableKey: string | null;
};

export const APP_VARIANTS = {
  development: {
    applicationId: 'app.werkflow.mobile.dev',
    name: 'WerkFlow Dev',
    backendUrl: DEV_BACKEND,
    supabaseUrl: DEV_SUPABASE,
    publishableKey: null,
  },
  staging: {
    applicationId: 'app.werkflow.mobile.staging',
    name: 'WerkFlow Staging',
    backendUrl: DEV_BACKEND,
    supabaseUrl: DEV_SUPABASE,
    publishableKey: null,
  },
  production: {
    applicationId: 'app.werkflow.mobile',
    name: 'WerkFlow',
    backendUrl: PRODUCTION_BACKEND,
    supabaseUrl: null,
    publishableKey: null,
  },
  test: {
    applicationId: 'app.werkflow.mobile.test',
    name: 'WerkFlow Test',
    backendUrl: STAND_IN,
    supabaseUrl: STAND_IN,
    publishableKey: 'sb_publishable_StandIn',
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
  if (url === null || publishableKey === null)
    throw new Error(
      `The ${variant} app cannot sign anyone in: enter its Supabase URL and publishable key in apps/mobile/src/variant.ts.`,
    );
  return { url, publishableKey };
}
