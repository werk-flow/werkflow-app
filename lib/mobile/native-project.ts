// The native projects `expo prebuild` generates in apps/mobile keep the application id of the
// variant they were generated for, and `expo run` regenerates them only when they are missing. A
// build for another APP_VARIANT would install the old id while Metro serves the new variant.

export type NativePlatform = 'android' | 'ios';

const APPLICATION_ID: Record<NativePlatform, RegExp> = {
  android: /^\s*applicationId\s+['"]([^'"]+)['"]/m,
  ios: /PRODUCT_BUNDLE_IDENTIFIER = "?([^";\s]+)"?;/,
};

/** The application id in a generated project's build file: android/app/build.gradle or the iOS project.pbxproj. */
function generatedApplicationId(platform: NativePlatform, buildFile: string): string | undefined {
  return APPLICATION_ID[platform].exec(buildFile)?.[1];
}

/** Why a build must not reuse the generated project, or undefined when it may. */
export function staleNativeProject(
  platform: NativePlatform,
  buildFile: string | undefined,
  expectedApplicationId: string,
): string | undefined {
  if (buildFile === undefined) return undefined;
  const generated = generatedApplicationId(platform, buildFile);
  if (generated === expectedApplicationId) return undefined;
  return `apps/mobile/${platform} was generated for ${generated ?? 'an unknown application id'}, not ${expectedApplicationId}. Run \`bunx expo prebuild --clean --platform ${platform}\` in apps/mobile, then build again.`;
}
