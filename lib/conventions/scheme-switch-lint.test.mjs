// Rule test: a test switches the colour scheme only through switchScheme (lib/testing/scheme.ts), which waits
// until the colour transitions have settled; schemeSelectors in eslint.config.mjs refuse every raw emulateMedia call.
import { expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

const eslint = createProbeLinter();

async function schemeMessages(source, filePath) {
  const [result] = await eslint.lintText(source, { filePath });
  // A probe ESLint ignored or could not parse reports no rule finding, so it would pass unlinted.
  const unlinted = result.messages.filter(({ fatal, ruleId }) => fatal || ruleId === null);
  if (unlinted.length > 0) {
    throw new Error(`${filePath} was not linted: ${unlinted.map(({ message }) => message).join('; ')}`);
  }
  return result.messages.filter(
    ({ ruleId, message }) => ruleId === 'no-restricted-syntax' && /switchScheme/.test(message),
  );
}

test('a raw emulateMedia call in a test is rejected, however it passes its options', async () => {
  const probes = [
    "await page.emulateMedia({ colorScheme: 'dark' });",
    "const media = { colorScheme: 'dark' } as const;\nawait page.emulateMedia(media);",
    "await page.emulateMedia({ 'colorScheme': 'dark' });",
    "const extra = { reducedMotion: 'reduce' } as const;\nawait page.emulateMedia({ ...extra, colorScheme: 'light' });",
    "await page['emulateMedia']({ colorScheme: 'dark' });",
  ];
  for (const filePath of ['tests/ui-contracts/scheme-probe.spec.ts', 'tests/audit/support/scheme-probe.ts']) {
    for (const source of probes) {
      expect(await schemeMessages(`export {};\n${source}`, filePath), `${filePath}: ${source}`).toHaveLength(
        1,
      );
    }
  }
});

test('switchScheme passes, and lib/testing/scheme.ts owns the one raw call', async () => {
  expect(
    await schemeMessages(
      "import { switchScheme } from '@/lib/testing/scheme';\nexport {};\nawait switchScheme(page, 'dark');",
      'tests/ui-contracts/scheme-probe.spec.ts',
    ),
  ).toEqual([]);
  expect(
    await schemeMessages(
      "export {};\nawait page.emulateMedia({ colorScheme: 'dark' });",
      'lib/testing/scheme-probe.ts',
    ),
  ).toEqual([]);
});
