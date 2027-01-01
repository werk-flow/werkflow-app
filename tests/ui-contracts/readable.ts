import { expect, type Locator } from '@playwright/test';

/**
 * Checks that a person can read the whole text where the page stands now: it is painted, and neither
 * its own box, a box around it nor the window cuts it off. `toBeVisible` passes for transparent and
 * clipped text. The fixture needs the app's stylesheet, and a role locator to miss `aria-hidden` text.
 */
export async function expectReadable(text: Locator): Promise<void> {
  await expect(text).toBeVisible();
  await expect
    .poll(
      () =>
        text.evaluate((element) => {
          const problems: string[] = [];
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const words = node.textContent?.trim();
            if (!words) continue;
            if (!node.parentElement?.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
              problems.push(`not painted: ${words}`);
            const range = document.createRange();
            range.selectNodeContents(node);
            const { left, right, top, bottom } = range.getBoundingClientRect();
            if (left < -1 || right > innerWidth + 1 || top < -1 || bottom > innerHeight + 1)
              problems.push(`outside the window: ${words}`);
            for (let box = node.parentElement; box; box = box.parentElement) {
              const { display, overflowX, overflowY } = getComputedStyle(box);
              if (display === 'inline' || display === 'contents') continue;
              const edge = box.getBoundingClientRect();
              if (
                (overflowX !== 'visible' && (left < edge.left - 1 || right > edge.right + 1)) ||
                (overflowY !== 'visible' && (top < edge.top - 1 || bottom > edge.bottom + 1))
              )
                problems.push(`cut off: ${words}`);
            }
          }
          return problems;
        }),
      'the whole text is readable',
    )
    .toEqual([]);
}
