import { expect, test, type Locator, type Page } from '@playwright/test';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

/** Creates the article from the line's picker and leaves its save waiting for the spec. */
async function createArticle(page: Page, line: Locator, name: string, saves: number): Promise<void> {
  await line.getByRole('combobox', { name: 'Artikel' }).click();
  await page.getByRole('button', { name: 'Neuen Artikel erstellen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Artikel erstellen' });
  await dialog.getByRole('textbox', { name: /^Name/ }).fill(name);
  await dialog.getByRole('button', { name: 'Erstellen', exact: true }).click();
  const [first, ...more] = Array.from({ length: saves }, () => 'create-article');
  if (first) await expectHeldWrite(page, first, ...more);
}

test('a quick-created article keeps its key until it succeeds', async ({ page }) => {
  await openContractFixture(page, 'work-template-material', { heading: 'Geplantes Material' });
  await page.getByRole('button', { name: 'Material', exact: true }).click();
  const line = page.getByTestId('work-template-material');

  const attempts = [
    { name: 'Pressbogen', answer: 'answer_lost' },
    { name: 'Pressbogen', answer: 'save_failed' },
    { name: 'Pressbogen', answer: 'answer_lost' },
    { name: 'Klemmring', answer: null },
    { name: 'Klemmring', answer: null },
  ];
  for (const [index, { name, answer }] of attempts.entries()) {
    await createArticle(page, line, name, index + 1);
    await answerHeldWrite(page, answer);
    await expect(line).not.toHaveAttribute('aria-busy', 'true');
  }

  const calls = await page.evaluate(() => window.uiContractWrites.calls);
  const create = z.object({ name: z.string(), attemptKey: uuidSchema });
  const sent = calls.map(({ input }) => create.parse(input));
  expect(sent.map(({ name }) => name)).toEqual(attempts.map(({ name }) => name));
  const [lost, repeated, afterFailure, otherName, afterSuccess] = sent.map(({ attemptKey }) => attemptKey);
  // A reported failure can hide a saved article just like a lost answer, so each repeat is the same attempt.
  expect([repeated, afterFailure]).toEqual([lost, lost]);
  expect(new Set([lost, otherName, afterSuccess]).size).toBe(3);
});

test('the answer of an earlier quick create leaves the key of a later one alone', async ({ page }) => {
  await openContractFixture(page, 'work-template-material', { heading: 'Geplantes Material' });
  const addLine = page.getByRole('button', { name: 'Material', exact: true });
  const lines = page.getByTestId('work-template-material');
  await addLine.click();
  await createArticle(page, lines, 'Pressbogen', 1);
  const answerFirst = await page.evaluateHandle(() => window.uiContractWrites.answer);
  await addLine.click();
  // The stub answers each create with its article „pipe“, so the first line changes its name.
  const secondLine = lines.filter({ hasNotText: /Pressbogen|pipe/ });
  const pending = page.getByRole('status', { name: 'Artikel wird erstellt' });
  await createArticle(page, secondLine, 'Klemmring', 2);
  const answerSecond = await page.evaluateHandle(() => window.uiContractWrites.answer);
  await answerFirst.evaluate((answer) => answer?.(null));
  await expect(pending).toHaveCount(1);
  await answerSecond.evaluate((answer) => answer?.('answer_lost'));
  await expect(pending).toHaveCount(0);
  await createArticle(page, secondLine, 'Klemmring', 3);

  const calls = await page.evaluate(() => window.uiContractWrites.calls);
  const keys = calls.map(({ input }) => z.object({ attemptKey: uuidSchema }).parse(input).attemptKey);
  expect(keys[2], 'the repeat of the lost create is the same attempt').toBe(keys[1]);
  expect(keys[1]).not.toBe(keys[0]);
});
