// Whether the built Android app keeps its files out of cloud backups and out of the transfer to another
// phone (Tier 2). The photos lie there without encryption of our own, and `allowBackup="false"` alone still
// lets some phones transfer them. The rules come from expo-secure-store's config plugin, so a change of
// that package, or a second plugin with rules, would open the files without a word.

/** The one kind of storage the rules may name. The app keeps nothing readable there. */
const ALLOWED_DOMAIN = 'sharedpref';
/** Each way out that Android always applies to an app of this target version. */
const REQUIRED = ['cloud-backup', 'device-transfer'];

/** The rules' file inside the APK. A Release build may shorten its path, so the resource table names it. */
export function extractionRulesFile(manifest: string, resources: string): string | undefined {
  const id = /:dataExtractionRules\(0x[0-9a-f]+\)=@(0x[0-9a-f]+)/.exec(manifest)?.[1];
  if (!id) return undefined;
  const entry = resources.split(/^\s*resource /m).find((text) => text.startsWith(`${id} `));
  return /\(file\) (\S+)/.exec(entry ?? '')?.[1];
}

/** The storage each section of the rules includes, from `aapt2 dump xmltree`. */
function includedDomains(rules: string): Map<string, string[]> {
  const sections = new Map<string, string[]>();
  let section: string[] = [];
  let including = false;
  for (const line of rules.split('\n')) {
    const element = /^\s*E: (\S+)/.exec(line)?.[1];
    if (element) {
      including = element === 'include';
      if (element !== 'include' && element !== 'exclude' && element !== 'data-extraction-rules')
        sections.set(element, (section = []));
    }
    const domain = /^\s*A: domain="([^"]*)"/.exec(line)?.[1];
    if (including && domain) section.push(domain);
  }
  return sections;
}

/** Why the built app's files could leave the phone, from the dumps of its manifest and its rules. */
export function backupProblems(manifest: string, rules: string): string[] {
  const sections = includedDomains(rules);
  return [
    ...(/:allowBackup\(0x[0-9a-f]+\)=false$/m.test(manifest) ? [] : ['android:allowBackup is not false']),
    ...REQUIRED.filter((name) => !sections.has(name)).map((name) => `the rules hold no <${name}>`),
    ...[...sections].flatMap(([name, domains]) => [
      // Without an include, everything goes.
      ...(domains.length ? [] : [`<${name}> includes everything, because it names no storage`]),
      ...domains
        .filter((domain) => domain !== ALLOWED_DOMAIN)
        .map((domain) => `<${name}> includes the storage „${domain}“`),
    ]),
  ];
}
