// Run from the repository root with the pinned bundletool.jar in phone-store.yml.
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { ALLOWED_ANDROID_PERMISSIONS, permissionProblems } from '../../apps/mobile/e2e/permissions';
import { at } from '../../lib/mobile/native-change-label';
import { isJsonRecord } from '../../lib/supabase/json';

type StoreBuild = { variant: 'staging' | 'production'; number: string };

function requireValue(field: string, value: unknown, expected: string) {
  if (value !== expected) throw new Error(`${field}: expected ${expected}, found ${String(value)}`);
}

function permissionNames(manifest: Record<string, unknown>, pattern: RegExp): string[] {
  return Object.entries(manifest).flatMap(([tag, nodes]) => {
    if (!pattern.test(tag)) return [];
    return (Array.isArray(nodes) ? nodes : [nodes]).map((node: unknown) => {
      const name = at(node, '@android:name');
      if (typeof name !== 'string') throw new Error(`Unnamed ${tag}`);
      if (at(node, '@android:maxSdkVersion') !== undefined) throw new Error(`${name} has a maximum SDK`);
      return name;
    });
  });
}

/** @internal Test the actual format printed by bundletool without a JVM. */
export function checkManifest(xml: string, build: StoreBuild) {
  // Bun's pinned runtime ships XML before the workspace type definitions do.
  const parser = at(Bun, 'XML', 'parse');
  if (typeof parser !== 'function') throw new Error('Bun.XML is required');
  const manifest = at(parser(xml), 'manifest');
  if (!isJsonRecord(manifest)) throw new Error('Missing Android manifest');
  const id = build.variant === 'staging' ? 'app.werkflow.mobile.staging' : 'app.werkflow.mobile';
  requireValue('application id', manifest['@package'], id);
  requireValue('build number', manifest['@android:versionCode'], build.number);
  requireValue('target API', at(manifest, 'uses-sdk', '@android:targetSdkVersion'), '36');

  const application = manifest.application;
  if (!isJsonRecord(application)) throw new Error('Missing application');
  for (const field of ['debuggable', 'usesCleartextTraffic'])
    requireValue(field, application[`@android:${field}`] ?? 'false', 'false');
  // A network security configuration overrides usesCleartextTraffic.
  if ('@android:networkSecurityConfig' in application) throw new Error('Unexpected networkSecurityConfig');
  if (xml.includes('expo.modules.devlauncher.')) throw new Error('Expo developer launcher');

  const own = permissionNames(manifest, /^permission$/);
  const permissions = permissionNames(manifest, /^uses-permission/).filter((name) => !own.includes(name));
  const problems = permissionProblems(permissions, ALLOWED_ANDROID_PERMISSIONS);
  if (problems.length) throw new Error(problems.join('\n'));
  return application;
}

/** @internal Exercise the headers of a 64-bit Android shared object without a cross-compiler. */
export function checkElf(name: string, library: Buffer) {
  if (!library.subarray(0, 6).equals(Buffer.from([0x7f, 69, 76, 70, 2, 1])))
    throw new Error(`${name}: expected little-endian ELF64`);
  const start = Number(library.readBigUInt64LE(32));
  const size = library.readUInt16LE(54);
  const count = library.readUInt16LE(56);
  let loads = 0;
  for (let index = 0; index < count; index++) {
    const header = start + index * size;
    if (library.readUInt32LE(header) !== 1) continue; // PT_LOAD
    loads++;
    const alignment = Number(library.readBigUInt64LE(header + 48));
    if (alignment < 16384) throw new Error(`${name}: LOAD alignment ${alignment} is below 16 KB`);
  }
  if (!loads) throw new Error(`${name}: no LOAD segments`);
}

/** The same compiled code and libraries ship at the APK root or in the bundle's base module. */
export function checkAndroidArchive(path: string, format: 'apk' | 'aab') {
  const root = format === 'apk' ? '' : 'base/';
  const entries = execFileSync('unzip', ['-Z1', path], { encoding: 'utf8' }).split('\n');
  const read = (name: string) => execFileSync('unzip', ['-p', path, name], { maxBuffer: 128 * 1024 * 1024 });
  if (entries.some((name) => /^META-INF\/.*\.(SF|RSA|DSA|EC|MF)$/i.test(name)))
    throw new Error('Android archive still carries a signature');
  // Release includes DevMenuPackage stubs. The fragment exists only in the working menu.
  const dex = entries.filter((name) =>
    format === 'apk' ? /^classes\d*\.dex$/.test(name) : /\/dex\/classes\d*\.dex$/.test(name),
  );
  if (!dex.length) throw new Error('No Android bytecode');
  for (const name of dex)
    if (read(name).includes('Lexpo/modules/devmenu/DevMenuFragment;'))
      throw new Error(`${name}: Expo developer menu`);

  for (const abi of ['armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64'])
    if (!entries.includes(`${root}lib/${abi}/libexpo-sqlite.so`))
      throw new Error(`Missing SQLite for ${abi}`);
  // Android's 16 KB page sizes apply to the two 64-bit ABIs.
  for (const name of entries.filter((entry) => /(?:^|\/)lib\/(arm64-v8a|x86_64)\/.*\.so$/.test(entry))) {
    checkElf(name, read(name));
    console.info(`16 KB: ${name}`);
  }
  const embedded: unknown = JSON.parse(read(root + 'assets/app.config').toString());
  return { embedded, read };
}

function checkBundle(path: string, build: StoreBuild) {
  const dump = (section: string) =>
    execFileSync('java', ['-jar', 'bundletool.jar', 'dump', section, `--bundle=${path}`], {
      encoding: 'utf8',
    });
  checkManifest(dump('manifest'), build);
  if (!dump('config').includes('PAGE_ALIGNMENT_16K')) throw new Error('Missing 16 KB ZIP alignment');
  const { embedded } = checkAndroidArchive(path, 'aab');
  requireValue('extra.variant', at(embedded, 'extra', 'variant'), build.variant);
  console.info(`Checked ${build.variant} build ${build.number}: ${statSync(path).size} bytes`);
}

if (import.meta.main) {
  const [, , path, variant, number] = process.argv;
  if (!path || (variant !== 'staging' && variant !== 'production') || !number)
    throw new Error('Usage: phone-binary-check.ts <aab> <staging|production> <build number>');
  checkBundle(path, { variant, number });
}
