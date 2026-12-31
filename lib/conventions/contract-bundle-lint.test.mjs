// Rule test: a test loads the contract bundle through loadContractBundle (tests/ui-contracts/open-fixture.ts);
// scriptPathSelectors in eslint.config.mjs refuse every addScriptTag that passes a file path.
import { expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

const eslint = createProbeLinter();

async function scriptPathMessages(source, filePath) {
  const [result] = await eslint.lintText(`export {};\n${source}`, { filePath });
  // A probe ESLint ignored or could not parse reports no rule finding, so it would pass unlinted.
  const unlinted = result.messages.filter(({ fatal, ruleId }) => fatal || ruleId === null);
  if (unlinted.length > 0) {
    throw new Error(`${filePath} was not linted: ${unlinted.map(({ message }) => message).join('; ')}`);
  }
  return result.messages.filter(
    ({ ruleId, message }) => ruleId === 'no-restricted-syntax' && /loadContractBundle/.test(message),
  );
}

test('a script tag loaded from a file path is refused in specs and support modules', async () => {
  const probes = [
    'await page.addScriptTag({ path: bundle });',
    "await page.addScriptTag({ 'path': bundle });",
    'await page.addScriptTag({ path: `${process.env.WERKFLOW_UI_CONTRACT_BUNDLES}/options.js` });',
  ];
  for (const filePath of [
    'tests/ui-contracts/bundle-probe.spec.ts',
    'tests/ui-contracts/bundle-probe-support.ts',
  ]) {
    for (const source of probes) {
      expect(await scriptPathMessages(source, filePath), `${filePath}: ${source}`).toHaveLength(1);
    }
  }
});

test('the shared loader and a script served by URL pass', async () => {
  for (const source of [
    'await loadContractBundle(page);',
    "await page.addScriptTag({ url: 'http://localhost/ui-contract-bundle.js' });",
  ]) {
    expect(await scriptPathMessages(source, 'tests/ui-contracts/bundle-probe.spec.ts')).toEqual([]);
  }
});
