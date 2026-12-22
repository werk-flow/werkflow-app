import type { Locator, Page } from '@playwright/test';
import {
  BUSY_SIGNAL_SELECTOR,
  ROUTE_REFRESH_SIGNAL,
  UNCONFIRMED_LAYER_SIGNAL,
} from '../../../lib/testing/spec-support/busy-signals';
import { busyElements } from './busy-elements';

/**
 * What is busy on the page besides `own`, a region that stays busy on purpose, such as a running answer: every
 * page-wide marker, and each busy element outside it. One line instead when `own` itself is not busy.
 */
export async function busyBesides(page: Page, own: Locator): Promise<string[]> {
  const [all, mine, ownBusy, markers] = await Promise.all([
    busyElements(page),
    busyElements(own),
    own.evaluateAll((roots, selector) => roots.some((root) => root.matches(selector)), BUSY_SIGNAL_SELECTOR),
    // A page-wide marker stands on the document, so every scan reports it, the region's own included.
    page.evaluate(
      (attributes) => attributes.filter((attribute) => document.documentElement.hasAttribute(attribute)),
      [ROUTE_REFRESH_SIGNAL, UNCONFIRMED_LAYER_SIGNAL],
    ),
  ]);
  if (!ownBusy) return ['the region that stays busy on purpose is not busy'];
  return [
    ...markers.map((attribute) => `page-wide marker ${attribute}`),
    ...all.filter((line) => !mine.includes(line)),
  ];
}
