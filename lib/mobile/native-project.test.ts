import { describe, expect, test } from 'bun:test';
import { staleNativeProject } from './native-project';

const gradle = "android {\n    defaultConfig {\n        applicationId 'app.werkflow.mobile.dev'\n    }\n}\n";
const pbxproj =
  'buildSettings = {\n\tPRODUCT_BUNDLE_IDENTIFIER = app.werkflow.mobile.staging;\n\tPRODUCT_NAME = WerkFlowStaging;\n};\n';

describe('a generated native project keeps its variant', () => {
  test('a project generated for the requested variant builds, on both platforms', () => {
    expect(staleNativeProject('android', gradle, 'app.werkflow.mobile.dev')).toBeUndefined();
    expect(staleNativeProject('ios', pbxproj, 'app.werkflow.mobile.staging')).toBeUndefined();
    expect(
      staleNativeProject('ios', 'PRODUCT_BUNDLE_IDENTIFIER = "app.werkflow.mobile";', 'app.werkflow.mobile'),
    ).toBeUndefined();
  });

  test('a build for another variant is refused with the clean prebuild that fixes it', () => {
    expect(staleNativeProject('android', gradle, 'app.werkflow.mobile.staging')).toBe(
      'apps/mobile/android was generated for app.werkflow.mobile.dev, not app.werkflow.mobile.staging. Run `bunx expo prebuild --clean --platform android` in apps/mobile, then build again.',
    );
    expect(staleNativeProject('ios', pbxproj, 'app.werkflow.mobile')).toContain(
      'generated for app.werkflow.mobile.staging, not app.werkflow.mobile.',
    );
    expect(staleNativeProject('ios', 'no identifier', 'app.werkflow.mobile')).toContain(
      'generated for an unknown application id',
    );
  });

  test('without a generated project, prebuild makes one for the requested variant', () => {
    expect(staleNativeProject('ios', undefined, 'app.werkflow.mobile')).toBeUndefined();
  });
});
