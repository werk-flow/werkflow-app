import { z } from 'zod';

// A new direct dependency carries its reason in lib/security/dependency-reasons.json (security.md,
// "Supply chain"). lib/security/dependency-reasons.test.ts compares every workspace's package.json
// with the merge base in each unit run. The list grows by design, so it is no shrink-only list.

const reasons = z.record(z.string(), z.string().trim().min(20));
const dependencyReasonsSchema = z
  .object({ packages: reasons, trustedDependencies: reasons, ageExceptions: reasons })
  .strict();
const dependencyMap = z.record(z.string(), z.string()).default({});
const manifestSchema = z.object({
  dependencies: dependencyMap,
  devDependencies: dependencyMap,
  optionalDependencies: dependencyMap,
  peerDependencies: dependencyMap,
  trustedDependencies: z.array(z.string()).default([]),
});
const bunfigSchema = z.object({
  install: z.object({ minimumReleaseAgeExcludes: z.array(z.string()).default([]) }),
});

const REASONS_FILE = 'lib/security/dependency-reasons.json';
const EXACT_VERSION = /^(?:@[^/@\s]+\/)?[^/@\s]+@\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/;

/** A `package.json` per path. */
export type Manifests = ReadonlyMap<string, string>;

/**
 * What a dependency fetches: the npm package, an `npm:` alias's target, or for any other source the
 * name with that source, which the release-age gate cannot judge. A workspace link fetches nothing.
 */
function fetchedPackage(name: string, spec: string): string | undefined {
  if (spec.startsWith('workspace:')) return undefined;
  const alias = /^npm:((?:@[^/@]+\/)?[^/@]+)@/.exec(spec)?.[1];
  if (alias) return alias;
  return /[:/]|\.(?:tgz|tar\.gz)$/.test(spec) ? `${name}@${spec}` : name;
}

/** Each fetched package and each trusted one, with the first manifest that names it. */
function declared(manifests: Manifests): { packages: Map<string, string>; trusted: Map<string, string> } {
  const packages = new Map<string, string>();
  const trusted = new Map<string, string>();
  for (const [path, text] of manifests) {
    const manifest = manifestSchema.parse(JSON.parse(text));
    for (const section of [
      manifest.dependencies,
      manifest.devDependencies,
      manifest.optionalDependencies,
      manifest.peerDependencies,
    ])
      for (const [name, spec] of Object.entries(section)) {
        const fetched = fetchedPackage(name, spec);
        if (fetched && !packages.has(fetched)) packages.set(fetched, path);
      }
    for (const name of manifest.trustedDependencies) if (!trusted.has(name)) trusted.set(name, path);
  }
  return { packages, trusted };
}

/** Every dependency without its reason, and every reason without its dependency. */
export function dependencyReasonProblems(input: {
  base: Manifests;
  current: Manifests;
  bunfig: string;
  lockfile: string;
  reasons: string;
}): string[] {
  const listed = dependencyReasonsSchema.parse(JSON.parse(input.reasons));
  const before = declared(input.base);
  const now = declared(input.current);
  const excluded = bunfigSchema.parse(Bun.TOML.parse(input.bunfig)).install.minimumReleaseAgeExcludes;
  const problems: string[] = [];

  for (const [name, path] of now.packages)
    if (!before.packages.has(name) && !Object.hasOwn(listed.packages, name))
      problems.push(
        `${name} is a new direct dependency (${path}). Add one sentence under "packages" in ${REASONS_FILE}: why we need it and why this package.`,
      );
  for (const [name, path] of now.trusted)
    if (!before.trusted.has(name) && !Object.hasOwn(listed.trustedDependencies, name))
      problems.push(
        `${name} may now run its install scripts (${path}). Add one sentence under "trustedDependencies" in ${REASONS_FILE}: what its scripts do and why we need them.`,
      );
  for (const entry of excluded) {
    if (!EXACT_VERSION.test(entry))
      problems.push(
        `bunfig.toml exempts "${entry}" from the release age. Name one exact version, "name@1.2.3"; a bare name exempts every future version.`,
      );
    else if (!input.lockfile.includes(`["${entry}"`))
      problems.push(
        `bunfig.toml exempts ${entry} from the release age, but bun.lock does not hold it. Remove the exception.`,
      );
    if (!Object.hasOwn(listed.ageExceptions, entry))
      problems.push(
        `bunfig.toml exempts ${entry} from the release age. Add one sentence under "ageExceptions" in ${REASONS_FILE}: which security fix cannot wait.`,
      );
  }

  const left = [
    ...Object.keys(listed.packages).filter((name) => !now.packages.has(name)),
    ...Object.keys(listed.trustedDependencies).filter((name) => !now.trusted.has(name)),
    ...Object.keys(listed.ageExceptions).filter((entry) => !excluded.includes(entry)),
  ];
  for (const name of left)
    problems.push(`${REASONS_FILE} explains ${name}, which is gone. Remove its entry.`);
  return problems;
}
