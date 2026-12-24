import { expect, test } from 'bun:test';
import { backupProblems, extractionRulesFile } from '../../e2e/backup-rules';

// What aapt2 36.0.0 prints for an APK with the rules of expo-secure-store 58, after `optimize
// --shorten-resource-paths`.
const MANIFEST = `N: android=http://schemas.android.com/apk/res/android (line=1)
  E: manifest (line=1)
    A: package="app.example.test" (Raw: "app.example.test")
      E: application (line=1)
        A: http://schemas.android.com/apk/res/android:allowBackup(0x01010280)=false
        A: http://schemas.android.com/apk/res/android:fullBackupContent(0x010104eb)=@0x7f010000
        A: http://schemas.android.com/apk/res/android:dataExtractionRules(0x0101063e)=@0x7f010001
`;
const RESOURCES = `Binary APK
Package name=app.example.test id=7f
  type xml id=01 entryCount=2
    resource 0x7f010000 xml/secure_store_backup_rules
      () (file) res/-K.xml type=XML
    resource 0x7f010001 xml/secure_store_data_extraction_rules
      () (file) res/Hq.xml type=XML
`;
const section = (name: string) => `    E: ${name} (line=5)
        E: include (line=6)
          A: domain="sharedpref" (Raw: "sharedpref")
          A: path="." (Raw: ".")
        E: exclude (line=7)
          A: domain="sharedpref" (Raw: "sharedpref")
          A: path="SecureStore" (Raw: "SecureStore")
`;
const RULES = `E: data-extraction-rules (line=4)\n${section('cloud-backup')}${section('device-transfer')}`;

test('the rules are read from the file the built app names, also under a shortened path', () => {
  expect(extractionRulesFile(MANIFEST, RESOURCES)).toBe('res/Hq.xml');
  expect(extractionRulesFile(MANIFEST.replace(/^.*dataExtractionRules.*$/m, ''), RESOURCES)).toBeUndefined();
});

test('an app whose files stay on the phone passes', () => {
  expect(backupProblems(MANIFEST, RULES)).toEqual([]);
});

test('every way a file could leave the phone is a problem', () => {
  const open: [string, string, string][] = [
    ['allowBackup', MANIFEST.replace('=false', '=true'), RULES],
    ['allowBackup', MANIFEST.replace(/^.*allowBackup.*$/m, ''), RULES],
    ['no <cloud-backup>', MANIFEST, ''],
    ['no <device-transfer>', MANIFEST, RULES.replace(section('device-transfer'), '')],
    ['includes everything', MANIFEST, RULES.replace(/^ +E: include/m, '        E: exclude')],
    ...['file', 'database', 'root', 'external'].map((domain): [string, string, string] => [
      `„${domain}“`,
      MANIFEST,
      RULES.replace('domain="sharedpref"', `domain="${domain}"`),
    ]),
  ];
  for (const [problem, manifest, rules] of open)
    expect(backupProblems(manifest, rules).join(), problem).toContain(problem);
});
