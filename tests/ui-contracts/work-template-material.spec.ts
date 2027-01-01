import { expect, test, type Page } from '@playwright/test';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

/** Creates the article from the line's picker and leaves its save waiting for the spec. */
async function createArticle(page: Page, name: string, saves: number, line = 0): Promise<void> {
  const row = page.getByTestId('work-template-material').nth(line);
  await row.getByRole('combobox', { name: 'Artikel' }).click();
  await page.getByRole('button', { name: 'Neuen Artikel erstellen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Artikel erstellen' });
  await dialog.getByRole('textbox', { name: /^Name/ }).fill(name);
  await dialog.getByRole('button', { name: 'Erstellen', exact: true }).click();
  const [first, ...more] = Array.from({ length: saves }, () => 'create-article');
  if (first) await expectHeldWrite(page, first, ...more);
}

test('a quick-created article keeps its key after a lost answer, and an answer ends the attempt', async ({
  page,
}) => {
  await openContractFixture(page, 'work-template-material', { heading: 'Geplantes Material' });
  await page.getByRole('button', { name: 'Material', exact: true }).click();

  const attempts = [
    { name: 'Pressbogen', answer: 'answer_lost' },
    { name: 'Pressbogen', answer: 'save_failed' },
    { name: 'Pressbogen', answer: 'answer_lost' },
    { name: 'Klemmring', answer: null },
    { name: 'Klemmring', answer: null },
  ];
  for (const [index, { name, answer }] of attempts.entries()) {
    await createArticle(page, name, index + 1);
    await answerHeldWrite(page, answer);
    await expect(page.getByTestId('work-template-material')).not.toHaveAttribute('aria-busy', 'true');
  }

  const calls = await page.evaluate(() => window.uiContractWrites.calls);
  const create = z.object({ name: z.string(), attemptKey: uuidSchema });
  const sent = calls.map(({ input }) => create.parse(input));
  expect(sent.map(({ name }) => name)).toEqual(attempts.map(({ name }) => name));
  const [lost, repeated, afterRefusal, otherName, afterSuccess] = sent.map(({ attemptKey }) => attemptKey);
  // The repeat of the lost one is the same attempt; its refusal ended it.
  expect(repeated).toBe(lost);
  expect(new Set([lost, afterRefusal, otherName, afterSuccess]).size).toBe(4);
});

test('the answer of an earlier quick create leaves the key of a later one alone', async ({ page }) => {
  await openContractFixture(page, 'work-template-material', { heading: 'Geplantes Material' });
  const addLine = page.getByRole('button', { name: 'Material', exact: true });
  const lines = page.getByTestId('work-template-material');
  await addLine.click();
  await addLine.click();

  await createArticle(page, 'Pressbogen', 1);
  const answerFirst = await page.evaluateHandle(() => window.uiContractWrites.answer);
  await createArticle(page, 'Klemmring', 2, 1);
  const answerSecond = await page.evaluateHandle(() => window.uiContractWrites.answer);
  await answerFirst.evaluate((answer) => answer?.(null));
  await expect(lines.nth(0)).not.toHaveAttribute('aria-busy', 'true');
  await answerSecond.evaluate((answer) => answer?.('answer_lost'));
  await expect(lines.nth(1)).not.toHaveAttribute('aria-busy', 'true');
  await createArticle(page, 'Klemmring', 3, 1);

  const calls = await page.evaluate(() => window.uiContractWrites.calls);
  const keys = calls.map(({ input }) => z.object({ attemptKey: uuidSchema }).parse(input).attemptKey);
  expect(keys[2], 'the repeat of the lost create is the same attempt').toBe(keys[1]);
  expect(keys[1]).not.toBe(keys[0]);
});
