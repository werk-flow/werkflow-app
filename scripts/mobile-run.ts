import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { APP_VARIANTS, appVariantNamed } from '../apps/mobile/src/variant';
import { staleNativeProject, type NativePlatform } from '../lib/mobile/native-project';
import { withWorkspaceTestLock } from '../lib/testing/runner/workspace-test-lock';

// `bun run mobile:android` and `bun run mobile:ios`: a development build of the phone app
// (docs/technical/architecture.md, "Make a development build"). Prebuild and compilation hold the
// workspace lock; Metro starts after the lock is released, because it serves until you stop it.
// `bun run mobile:start` starts only Metro. Metro opens the app through the variant's own scheme.
const command = process.argv[2];
if (command !== 'android' && command !== 'ios' && command !== 'start') {
  console.error('Usage: bun scripts/mobile-run.ts <android|ios|start>');
  process.exit(2);
}
const app = resolve(import.meta.dir, '../apps/mobile');
const expo = resolve(import.meta.dir, '../node_modules/.bin/expo');
const { applicationId } = APP_VARIANTS[appVariantNamed(process.env.APP_VARIANT)];
const run = (args: string[]): Promise<number> =>
  Bun.spawn([expo, ...args], { cwd: app, stdio: ['inherit', 'inherit', 'inherit'] }).exited;
const metro = (): Promise<number> => run(['start', '--dev-client', '--scheme', applicationId]);

if (command === 'start') process.exit(await metro());
const platform: NativePlatform = command;

function generatedBuildFile(): string | undefined {
  if (platform === 'android') {
    const gradle = join(app, 'android/app/build.gradle');
    return existsSync(gradle) ? readFileSync(gradle, 'utf8') : undefined;
  }
  const ios = join(app, 'ios');
  const project = existsSync(ios) ? readdirSync(ios).find((name) => name.endsWith('.xcodeproj')) : undefined;
  return project ? readFileSync(join(ios, project, 'project.pbxproj'), 'utf8') : undefined;
}

const stale = staleNativeProject(platform, generatedBuildFile(), applicationId);
if (stale) {
  console.error(stale);
  process.exit(1);
}
const built = await withWorkspaceTestLock({ operation: `mobile ${platform} build` }, () =>
  run([`run:${platform}`, '--no-bundler']),
);
process.exit(built === 0 ? await metro() : built);
