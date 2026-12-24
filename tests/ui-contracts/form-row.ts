import { expect, type Locator } from '@playwright/test';

/** One form row: equal columns 24 px apart on desktop; on phones full width, in the same order. */
export async function expectRow(
  controls: readonly Locator[],
  layout: 'side by side' | 'stacked',
): Promise<void> {
  const boxes = await Promise.all(
    controls.map(async (control) => {
      await expect(control).toBeVisible();
      // The field, not the control: a price shares its field with the button that removes it.
      return control.evaluate((element) => {
        const { left, right, top } = (
          element.closest('[data-slot="field"]') ?? element
        ).getBoundingClientRect();
        return { left: Math.round(left), right: Math.round(right), top: Math.round(top) };
      });
    }),
  );
  for (const [index, box] of boxes.entries()) {
    const previous = boxes[index - 1];
    if (!previous) continue;
    if (layout === 'side by side') {
      expect(box.top).toBe(previous.top);
      expect(Math.abs(box.left - previous.right - 24)).toBeLessThanOrEqual(1);
    } else {
      expect([box.left, box.right]).toEqual([previous.left, previous.right]);
      expect(box.top).toBeGreaterThan(previous.top);
    }
  }
}
