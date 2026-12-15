import { appendFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page } from '@playwright/test';

import { currentRunKey, runDirectory } from '../../golden/support/run-state';

// Layout stability by region and phase (docs/technical/performance.md,
// "Check layout stability"). The browser's layout-shift entries are recorded
// from the first paint; each shift names the region it moved: the page
// header, a usable list, a card by its title, the page body or a landmark.
// The audit marks the moment the page is usable (no skeleton left, main
// thread settled); a shift after that mark without a recent input is a
// defect, because the audited world is quiet and no second session writes.

type RecordedShift = { value: number; startTime: number; hadRecentInput: boolean; regions: string[] };
export type ShiftReport = {
  /** Shift score per region before the page became usable: skeletons that differ from their content. */
  streaming: Record<string, number>;
  /** Every shift after the page became usable that no input caused. */
  afterUsable: { region: string; value: number }[];
};

declare global {
  interface Window {
    __werkflowShifts?: { shifts: RecordedShift[]; usableAt: number | null };
  }
}

function recorderScript(): void {
  if (window.__werkflowShifts) return;
  const state: { shifts: RecordedShift[]; usableAt: number | null } = { shifts: [], usableAt: null };
  window.__werkflowShifts = state;
  const regionOf = (node: Node | null): string => {
    let element: Element | null = node instanceof Element ? node : (node?.parentElement ?? null);
    for (; element; element = element.parentElement) {
      if (element.hasAttribute('data-page-header')) return 'page-header';
      const usable = element.getAttribute('data-usable-content-name');
      if (usable) return `list:${usable}`;
      if (element.getAttribute('data-slot') === 'card') {
        const title = element.querySelector('[data-slot="card-title"]')?.textContent?.trim();
        return `card:${(title ?? '').slice(0, 40) || 'untitled'}`;
      }
      if (element.hasAttribute('data-page-body')) return 'page-body';
      const label = element.getAttribute('aria-label');
      if (element.tagName === 'NAV') return `navigation:${label ?? ''}`;
      if (element.tagName === 'ASIDE') return 'sidebar';
      if (element.tagName === 'HEADER') return 'app-header';
      if (element.tagName === 'MAIN') return 'main';
    }
    return 'unnamed';
  };
  const sourceNode = (source: unknown): Node | null =>
    typeof source === 'object' && source !== null && 'node' in source && source.node instanceof Node
      ? source.node
      : null;
  try {
    new PerformanceObserver((list) => {
      for (const shift of list.getEntries()) {
        // Every layout-shift entry carries these fields (Layout Instability API).
        if (!('value' in shift) || typeof shift.value !== 'number') continue;
        if (!('hadRecentInput' in shift) || typeof shift.hadRecentInput !== 'boolean') continue;
        const sources: unknown[] = 'sources' in shift && Array.isArray(shift.sources) ? shift.sources : [];
        state.shifts.push({
          value: shift.value,
          startTime: shift.startTime,
          hadRecentInput: shift.hadRecentInput,
          regions: [...new Set(sources.map((source) => regionOf(sourceNode(source))))],
        });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {
    // best-effort: a browser without the Layout Instability API records nothing.
  }
}

export async function installShiftRecorder(page: Page): Promise<void> {
  await page.addInitScript(recorderScript);
}

/** Forgets the shifts recorded so far: a lab step measures from its own start. */
export async function resetShifts(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = window.__werkflowShifts;
    if (!state) return;
    state.shifts = [];
    state.usableAt = null;
  });
}

/** Marks the page usable: every later shift without an input fails. */
export async function markUsable(page: Page): Promise<void> {
  await page.evaluate(() => {
    if (window.__werkflowShifts) window.__werkflowShifts.usableAt = performance.now();
  });
}

/**
 * Watches the usable page for a second of animation frames, then reports the
 * shifts by region and phase.
 */
export async function shiftsAfterUsable(page: Page, route: string): Promise<ShiftReport> {
  await markUsable(page);
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        let frames = 60;
        const next = (): void => {
          frames -= 1;
          if (frames <= 0) done();
          else requestAnimationFrame(next);
        };
        requestAnimationFrame(next);
      }),
  );
  const report = await readShifts(page, false);
  // The streaming scores per region, beside the run's evidence, for the skeleton review.
  const directory = runDirectory(currentRunKey());
  mkdirSync(directory, { recursive: true });
  appendFileSync(resolve(directory, 'layout-shifts.ndjson'), `${JSON.stringify({ route, ...report })}\n`);
  return report;
}

/**
 * A lab step's check: no shift after its usable result, also none within
 * 500 ms of the step's own input, which its usable result follows that
 * closely. A step the baseline names must still move, or its entry is stale.
 */
export async function expectNoShiftAfterUsable(
  page: Page,
  stepId: string,
  baselined: boolean,
): Promise<void> {
  const { afterUsable } = await readShifts(page, true);
  if (!baselined) {
    expect(afterUsable, `${stepId}: content moved after the step's result was usable`).toEqual([]);
    return;
  }
  expect(
    afterUsable.length,
    `${stepId}: nothing moved after usable; remove its entry from lib/testing/lab-shift-baseline.json`,
  ).toBeGreaterThan(0);
}

/** The shifts by phase; with `countInput`, a shift after usable counts even within 500 ms of an input. */
async function readShifts(page: Page, countInput: boolean): Promise<ShiftReport> {
  return page.evaluate((countInput) => {
    const state = window.__werkflowShifts;
    const report: ShiftReport = { streaming: {}, afterUsable: [] };
    if (!state) return report;
    for (const shift of state.shifts) {
      const regions = shift.regions.length ? shift.regions : ['unnamed'];
      if (state.usableAt === null || shift.startTime < state.usableAt) {
        for (const region of regions)
          report.streaming[region] = Number(((report.streaming[region] ?? 0) + shift.value).toFixed(4));
      } else if (countInput || !shift.hadRecentInput) {
        for (const region of regions)
          report.afterUsable.push({ region, value: Number(shift.value.toFixed(4)) });
      }
    }
    return report;
  }, countInput);
}
