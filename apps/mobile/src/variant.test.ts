import { describe, expect, test } from 'bun:test';
import { APP_VARIANTS, appVariantNamed } from './variant';

describe('app variants', () => {
  test('an unset APP_VARIANT builds the development app, a misspelled one fails the build', () => {
    expect(appVariantNamed(undefined)).toBe('development');
    expect(appVariantNamed('')).toBe('development');
    expect(appVariantNamed('staging')).toBe('staging');
    expect(() => appVariantNamed('prod')).toThrow('APP_VARIANT "prod"');
  });

  test('only the production app talks to PROD, and each variant installs under its own id', () => {
    const { development, staging, production } = APP_VARIANTS;
    expect(production).toEqual({
      applicationId: 'app.werkflow.mobile',
      name: 'WerkFlow',
      backendUrl: 'https://app.werk-flow.app',
    });
    expect(staging.applicationId).toBe('app.werkflow.mobile.staging');
    expect(development.backendUrl).toBe(staging.backendUrl);
    expect(staging.backendUrl).not.toBe(production.backendUrl);
    expect(new Set(Object.values(APP_VARIANTS).map((variant) => variant.applicationId)).size).toBe(3);
  });
});
