import { expect, type Locator } from '@playwright/test';

/** One form row: equal columns 24 px apart on desktop; on phones full width, in the same order. */
export async function expectRow(
  controls: readonly Locator[],
  layout: 'side by side' | 'stacked',
): Promise<void> {
  const boxes = await Promise.all(
    controls.map(async (control) => {
      await expect(control).toBeVisible();
      return control.evaluate(fieldLayout);
    }),
  );
  for (const [index, box] of boxes.entries()) {
    const previous = boxes[index - 1];
    if (!previous) continue;
    if (layout === 'side by side') {
      expect(box.top).toBe(previous.top);
      expect(Math.abs(box.left - previous.right - 24)).toBeLessThanOrEqual(1);
      expect(Math.abs(box.right - box.left - (previous.right - previous.left))).toBeLessThanOrEqual(1);
    } else {
      expect([box.left, box.right]).toEqual([previous.left, previous.right]);
      expect(box.top).toBeGreaterThan(previous.top);
    }
  }
}

/**
 * The control's field in its dialog, since a price shares its field with the button that removes it.
 * Offsets are layout values: unlike a bounding box they hold still while the dialog zooms or slides in.
 * Size the window before the dialog opens: crossing the breakpoint animates an open dialog's own width.
 */
function fieldLayout(control: Element): { left: number; right: number; top: number } {
  const field = control.closest('[data-slot="field"]');
  if (!(field instanceof HTMLElement)) throw new Error('The control has no form field.');
  let left = 0;
  let top = 0;
  for (let node: Element | null = field; node instanceof HTMLElement; node = node.offsetParent) {
    left += node.offsetLeft;
    top += node.offsetTop;
  }
  return { left, right: left + field.offsetWidth, top };
}
