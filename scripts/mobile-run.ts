import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { APP_VARIANTS, appVariantNamed } from '../apps/mobile/src/variant';
import { staleNativeProject, type NativePlatform } from '../lib/mobile/native-project';
import { withWorkspaceTestLock } from '../lib/testing/runner/workspace-test-lock';

// `bun run mobile:android` and `bun run mobile:ios`: a development build of the phone app
// (docs/technical/architecture.md, "Make a development build"). Prebuild and compilation hold the
// workspace lock; Metro starts after the lock is released, because it serves until you stop it.
const platform = process.argv[2];
if (platform !== 'android' && platform !== 'ios') {
  console.error('Usage: bun scripts/mobile-run.ts <android|ios> [expo run options]');
  process.exit(2);
}
const nativePlatform: NativePlatform = platform;
const app = resolve(import.meta.dir, '../apps/mobile');
const expo = resolve(import.meta.dir, '../node_modules/.bin/expo');

function generatedBuildFile(): string | undefined {
  if (nativePlatform === 'android') {
    const gradle = join(app, 'android/app/build.gradle');
    return existsSync(gradle) ? readFileSync(gradle, 'utf8') : undefined;
  }
  const ios = join(app, 'ios');
  const project = existsSync(ios) ? readdirSync(ios).find((name) => name.endsWith('.xcodeproj')) : undefined;
  return project ? readFileSync(join(ios, project, 'project.pbxproj'), 'utf8') : undefined;
}

const { applicationId } = APP_VARIANTS[appVariantNamed(process.env.APP_VARIANT)];
const stale = staleNativeProject(nativePlatform, generatedBuildFile(), applicationId);
if (stale) {
  console.error(stale);
  process.exit(1);
}
const run = (args: string[]): Promise<number> =>
  Bun.spawn([expo, ...args], { cwd: app, stdio: ['inherit', 'inherit', 'inherit'] }).exited;
const built = await withWorkspaceTestLock({ operation: `mobile ${nativePlatform} build` }, () =>
  run([`run:${nativePlatform}`, '--no-bundler', ...process.argv.slice(3)]),
);
process.exit(built === 0 ? await run(['start', '--dev-client']) : built);
