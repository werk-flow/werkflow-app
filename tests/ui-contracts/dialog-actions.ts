import { expect, type Locator, type Page } from '@playwright/test';

/** Both footer owners end at the dialog's inner edge, below the scroll area. */
export async function expectDockedActions(footer: Locator) {
  const edges = await footer.evaluate(async (row) => {
    const dialog = row.closest('[data-pattern="dialog"]');
    if (!dialog) throw new Error('Expected a dialog around the actions');
    await Promise.all(dialog.getAnimations().map((animation) => animation.finished));
    const style = getComputedStyle(dialog);
    return {
      bottom: row.getBoundingClientRect().bottom,
      innerEdge:
        dialog.getBoundingClientRect().bottom -
        parseFloat(style.borderBottomWidth) -
        parseFloat(style.paddingBottom),
    };
  });
  expect(edges.bottom).toBe(edges.innerEdge);
}

/** Leave an edited dialog and confirm the loss of the draft. */
export async function discardDialogEdits(page: Page) {
  await page.keyboard.press('Escape');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Verwerfen', exact: true }).click();
}
