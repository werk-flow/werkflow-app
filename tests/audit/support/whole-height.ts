import type { Page } from '@playwright/test';
import { settled } from '../../golden/support/steps/interaction';

// A phone acceptance capture shows the page at its whole height, as the signed-off mockup renders do
// (#848, "No drift"): the viewport grows until no scroll body that grows with it hides content.

/** The mark a whole-height capture keeps on each scroll body in main while it measures them. */
const SCROLL_BODY = 'data-capture-scroll-body';
/** How far the probe grows the viewport to find the scroll bodies that grow with it. */
const PROBE_PX = 8;
/** A body such as a virtual list can show more once taller, so the page grows for at most this many steps. */
const MAX_STEPS = 4;

type Bodies = Record<string, { hidden: number; height: number }>;

/** Runs in the page: each scroll body in main that hides content or was marked before, by its mark. */
function scrollBodies(attribute: string): Bodies {
  const main = document.querySelector('main');
  const bodies: Bodies = {};
  for (const element of main ? [main, ...main.querySelectorAll('*')] : []) {
    const overflow = getComputedStyle(element).overflowY;
    const hidden = element.scrollHeight - element.clientHeight;
    if ((overflow !== 'auto' && overflow !== 'scroll') || (hidden <= 0 && !element.hasAttribute(attribute)))
      continue;
    if (!element.hasAttribute(attribute))
      element.setAttribute(attribute, String(document.querySelectorAll(`[${attribute}]`).length));
    bodies[element.getAttribute(attribute) ?? ''] = { hidden, height: element.clientHeight };
  }
  return bodies;
}

function unmarkScrollBodies(attribute: string): void {
  for (const element of document.querySelectorAll(`[${attribute}]`)) element.removeAttribute(attribute);
}

/**
 * Runs `shoot` on the page grown to its whole height, then gives the page back its viewport. Only scroll bodies that grow
 * with the viewport drive the growth: a probe finds them, and a body leaves them once it stops taking the
 * room it is given, at a fixed or capped height. Such a body keeps its scroll, as the mockup draws it, and
 * room no body took is given back, so the capture has no blank band.
 */
export async function atWholeHeight(
  page: Page,
  viewport: { width: number; height: number },
  shoot: () => Promise<void>,
  /** What the page shows again after each resize; a held loading view proves its state instead of settling. */
  ready: () => Promise<void> = () => settled(page),
): Promise<void> {
  const resize = async (height: number): Promise<void> => {
    await page.setViewportSize({ width: viewport.width, height });
    await ready();
  };
  const measure = (): Promise<Bodies> => page.evaluate(scrollBodies, SCROLL_BODY);
  try {
    const before = await measure();
    if (!Object.keys(before).length) return await shoot();
    await resize(viewport.height + PROBE_PX);
    const probed = await measure();
    let growing = Object.keys(before).filter((id) => (probed[id]?.height ?? 0) > (before[id]?.height ?? 0));
    let height = viewport.height;
    await resize(height);
    for (let step = 0; step < MAX_STEPS && growing.length; step += 1) {
      const bodies = await measure();
      const hidden = Math.max(0, ...growing.map((id) => bodies[id]?.hidden ?? 0));
      if (hidden <= 0) break;
      await resize(height + hidden);
      const grown = await measure();
      const gained = (id: string): number => (grown[id]?.height ?? 0) - (bodies[id]?.height ?? 0);
      const taken = Math.max(0, ...growing.map(gained));
      height += taken;
      if (taken < hidden) await resize(height);
      // A body that still hides content after less room than it was given reached its cap.
      growing = growing.filter((id) => (grown[id]?.hidden ?? 0) > 0 && gained(id) >= hidden);
    }
    await shoot();
  } finally {
    await page.evaluate(unmarkScrollBodies, SCROLL_BODY);
    await resize(viewport.height);
  }
}
