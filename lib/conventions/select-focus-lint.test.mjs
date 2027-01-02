// Rule test: a spec waits for a closed select's focus before the next key (specSelectors in eslint.config.mjs).
import { expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

const eslint = createProbeLinter();
const choose = "await page.getByRole('option', { name: 'Telefon', exact: true }).click();";

async function focusMessages(source) {
  const [result] = await eslint.lintText(`export {};\n${source}`, {
    filePath: 'tests/ui-contracts/select-focus-probe.spec.ts',
  });
  // A probe ESLint ignored or could not parse would pass unlinted.
  expect(result.messages.filter(({ fatal, ruleId }) => fatal || ruleId === null)).toEqual([]);
  return result.messages.filter(
    ({ ruleId, message }) => ruleId === 'no-restricted-syntax' && /toBeFocused/.test(message),
  );
}

test('a key pressed right after an option click is refused', async () => {
  const filtered = "await page.getByRole('option').filter({ hasText: 'Telefon' }).click();";
  for (const source of [
    `${choose}\nawait save.press('Enter');`,
    `${choose}\nawait page.keyboard.press('Space');`,
    `${choose}\nawait pressKey(page, 'Enter', { into: save });`,
    `${filtered}\nawait save.press('Enter');`,
  ]) {
    expect(await focusMessages(source), source).toHaveLength(1);
  }
});

test('a key after the focus check passes, and so does Escape on a list that stays open', async () => {
  for (const next of [
    "await expect(channel).toBeFocused();\nawait save.press('Enter');",
    "await page.keyboard.press('Escape');",
  ]) {
    expect(await focusMessages(`${choose}\n${next}`), next).toEqual([]);
  }
});
