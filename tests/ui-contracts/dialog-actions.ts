import { expect, type Locator } from '@playwright/test';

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
