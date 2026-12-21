import type { Page } from '@playwright/test';

// A colour scheme switch in a test. Registry parts transition their colours, so a colour read right after
// `emulateMedia` can catch a value between the two schemes: a capture freezes a wrong frame, and the drift
// check reports a colour that is no token. Every switch waits until the transitions have settled; the
// product keeps them. eslint.config.mjs refuses a scheme switch anywhere else in the tests.

/** Runs in the page: waits until each CSS transition has finished or been cancelled. Reading the animations flushes styles, so a switch's transitions are among them. */
async function transitionsSettled(): Promise<void> {
  await Promise.allSettled(
    document
      .getAnimations()
      .filter((animation) => animation instanceof CSSTransition)
      .map((animation) => animation.finished),
  );
}

/** Waits until the page's CSS transitions have settled, so its computed colours are the ones it ends on. */
export async function settleTransitions(page: Page): Promise<void> {
  await page.evaluate(transitionsSettled);
}

/** Switches the emulated colour scheme and waits for the page to arrive in it. */
export async function switchScheme(
  page: Page,
  colorScheme: 'light' | 'dark',
  options: { reducedMotion?: 'reduce' } = {},
): Promise<void> {
  await page.emulateMedia({ colorScheme, ...options });
  await settleTransitions(page);
}
