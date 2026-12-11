import type { Page } from '@playwright/test';
import type { LoadingFrame } from '../../../lib/testing/skeleton-geometry/geometry';

declare global {
  interface Window {
    __skeletonGeometry?: { frames: LoadingFrame[]; stop: () => void; read: () => LoadingFrame };
  }
}

/** Starts before the gesture and samples every painted frame, including intermediate Suspense fallbacks. */
export async function startSkeletonGeometry(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.__skeletonGeometry?.stop();
    const visible = (element: Element): boolean => {
      const box = element.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden';
    };
    const boxOf = (element: Element) => {
      const box = element.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    };
    const headers = Array.from(document.querySelectorAll('main [data-page-header]'));
    const read = (): LoadingFrame => {
      const parts: LoadingFrame['parts'] = {};
      const skeletons: LoadingFrame['skeletons'] = {};
      const main = document.querySelector('main');
      for (const selector of ['[data-page-header]', '[data-page-body]', '[data-scroll-region="area-nav"]']) {
        main?.querySelectorAll(selector).forEach((element, index) => {
          if (visible(element)) parts[`${selector}:${index}`] = boxOf(element);
        });
      }
      // A transparent single wrapper is not a region. Compare the boxes of the
      // actual content columns, rather than a full-width wrapper hiding drift.
      let body = main?.querySelector('[data-page-body]') ?? null;
      while (
        body?.children.length === 1 &&
        body.firstElementChild &&
        !body.firstElementChild.matches('[data-slot="skeleton"], table, [data-slot="card"]') &&
        !body.firstElementChild.querySelector(':scope > [data-slot="list-row"]')
      ) {
        body = body.firstElementChild;
      }
      Array.from(body?.children ?? [])
        .filter(visible)
        .forEach((element, index) => {
          const box = boxOf(element);
          // Loaded row counts vary. The position and width of each region must not.
          parts[`content:${index}`] = { ...box, height: 0 };
        });
      // DetailColumns owns these tracks, including grids nested inside cards.
      main?.querySelectorAll('[class~="@container/detail"] > *').forEach((grid, index) => {
        Array.from(grid.children)
          .filter(visible)
          .forEach((column, at) => {
            parts[`detail:${index}:${at}`] = { ...boxOf(column), height: 0 };
          });
      });
      main?.querySelectorAll('[data-slot="skeleton"]').forEach((element) => {
        if (!visible(element)) return;
        let region = element;
        while (
          region.parentElement &&
          region.parentElement !== body &&
          !region.parentElement.matches('[data-page-header], [data-page-body]')
        )
          region = region.parentElement;
        const key = region.closest('[data-page-header]')
          ? 'header'
          : `content:${Array.from(body?.children ?? []).indexOf(region)}`;
        (skeletons[key] ??= []).push(boxOf(element));
      });
      const currentHeaders = Array.from(document.querySelectorAll('main [data-page-header]'));
      return {
        parts,
        skeletons,
        headerRetained:
          headers.length === currentHeaders.length &&
          headers.every((header, index) => header === currentHeaders[index]),
      };
    };
    const frames: LoadingFrame[] = [];
    let handle = 0;
    let previous = '';
    const record = (): void => {
      const frame = read();
      const signature = JSON.stringify(frame);
      if (signature !== previous) frames.push(frame);
      previous = signature;
      handle = requestAnimationFrame(record);
    };
    window.__skeletonGeometry = { frames, read, stop: () => cancelAnimationFrame(handle) };
    record();
  });
}

export async function readSkeletonGeometry(page: Page): Promise<LoadingFrame> {
  return page.evaluate(() => {
    const recorder = window.__skeletonGeometry;
    if (!recorder) throw new Error('The skeleton geometry recorder was not installed before the gesture.');
    return recorder.read();
  });
}

export async function stopSkeletonGeometry(page: Page): Promise<LoadingFrame[]> {
  return page.evaluate(() => {
    const recorder = window.__skeletonGeometry;
    if (!recorder) throw new Error('The skeleton geometry recorder was lost during navigation.');
    recorder.stop();
    return recorder.frames;
  });
}
