import { expect, test, type Page } from '@playwright/test';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

/** Creates the article from the line's picker and leaves its save waiting for the spec. */
async function createArticle(page: Page, name: string, saves: number): Promise<void> {
  const row = page.getByTestId('work-template-material');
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
