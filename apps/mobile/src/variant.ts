// The three builds of the app (decision 0013, "Two apps"). One table decides each variant's
// application id, name and backend, so a staging or development build can never be pointed at
// PROD by an environment value. Every value here is public and ships in the app.

const DEV_BACKEND = 'https://werkflow-app-git-main-werkflows-projects.vercel.app';
const PRODUCTION_BACKEND = 'https://app.werk-flow.app';

export const APP_VARIANTS = {
  development: { applicationId: 'app.werkflow.mobile.dev', name: 'WerkFlow Dev', backendUrl: DEV_BACKEND },
  staging: {
    applicationId: 'app.werkflow.mobile.staging',
    name: 'WerkFlow Staging',
    backendUrl: DEV_BACKEND,
  },
  production: { applicationId: 'app.werkflow.mobile', name: 'WerkFlow', backendUrl: PRODUCTION_BACKEND },
} as const;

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
