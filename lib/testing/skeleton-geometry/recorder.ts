import type { Page } from '@playwright/test';
import type { LoadingFrame } from './geometry';

type Recorder = {
  frames: LoadingFrame[];
  headers: Element[];
  visible: (element: Element) => boolean;
  columnsOf: (element: Element | null) => Element[];
  boxOf: (element: Element) => LoadingFrame['parts'][string];
  readShell: (parts: LoadingFrame['parts'], skeletons: LoadingFrame['skeletons']) => void;
  stop: () => void;
  read: () => LoadingFrame;
};
declare global {
  interface Window {
    __skeletonGeometry?: Recorder;
  }
}

async function initializeRecorder(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.__skeletonGeometry?.stop();
    const visible = (element: Element): boolean => {
      const box = element.getBoundingClientRect();
      return (
        box.width > 0 &&
        box.height > 0 &&
        element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      );
    };
    // `KeptRecordRegion` puts plain blocks around a loaded record that its loading page does not have. They are
    // no region: what stands in them is compared, part by part.
    const regionsIn = (element: Element): Element[] => {
      if (!element.matches('[data-slot="kept-record"]')) return [element];
      let block = element;
      for (;;) {
        const [only, second] = Array.from(block.children);
        if (!only || second) return Array.from(block.children);
        block = only;
      }
    };
    // A list's preview (`ListContentFrame`) is a column only where the width shows it.
    const columnsOf = (element: Element | null): Element[] =>
      Array.from(element?.children ?? [])
        .flatMap(regionsIn)
        .filter((child) => !child.matches('[data-pattern-region="detail"]') || visible(child));
    const boxOf = (element: Element) => {
      const box = element.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    };
    window.__skeletonGeometry = {
      frames: [],
      headers: Array.from(document.querySelectorAll('main [data-page-header]')).filter(visible),
      visible,
      columnsOf,
      boxOf,
      readShell: () => {
        throw new Error('The shell reader is not installed yet.');
      },
      stop: () => undefined,
      read: () => {
        throw new Error('The geometry reader is not installed yet.');
      },
    };
  });
}

async function installFrameReader(page: Page): Promise<void> {
  await page.evaluate(() => {
    const recorder = window.__skeletonGeometry;
    if (!recorder) throw new Error('Initialize the geometry recorder before installing its reader.');
    const { visible, columnsOf, boxOf, headers } = recorder;
    recorder.read = (): LoadingFrame => {
      const parts: LoadingFrame['parts'] = {};
      const skeletons: LoadingFrame['skeletons'] = {};
      const rowCountDependentParts: string[] = [];
      const contentPart = (key: string, element: Element, rows = element): void => {
        parts[key] = boxOf(element);
        if (
          rows.matches('table, [data-slot="list-row"]') ||
          rows.querySelector('table, [data-slot="list-row"]')
        )
          rowCountDependentParts.push(key);
      };
      const main = document.querySelector('main');
      for (const selector of ['[data-page-header]', '[data-page-body]', '[data-scroll-region="area-nav"]']) {
        main?.querySelectorAll(selector).forEach((element, index) => {
          if (visible(element)) parts[`${selector}:${index}`] = boxOf(element);
        });
      }
      // A transparent single wrapper is not a region. Compare the boxes of the
      // actual content columns, rather than a full-width wrapper hiding drift.
      let body = main?.querySelector('[data-page-body]') ?? null;
      for (;;) {
        const [only, second] = columnsOf(body);
        if (
          !only ||
          second ||
          only.children.length === 0 ||
          only.matches('[data-slot="skeleton"], table, [data-slot="card"]') ||
          only.querySelector(':scope > [data-slot="list-row"]')
        )
          break;
        body = only;
      }
      const contentRegions = new Map<Element, string>();
      columnsOf(body)
        .filter(visible)
        .forEach((element, index) => {
          contentPart(`content:${index}`, element);
          contentRegions.set(element, `content:${index}`);
        });
      // DetailColumns owns these tracks, including grids nested inside cards.
      const detailColumns = new Map<Element, string>();
      main?.querySelectorAll('[class~="@container/detail"] > *').forEach((grid, index) => {
        Array.from(grid.children).forEach((column, at) => {
          if (!visible(column)) return;
          const key = `detail:${index}:${at}`;
          // The facts track stretches to its grid, so the rows beside it set its height.
          contentPart(key, column, column.matches('.record-track') ? grid : column);
          detailColumns.set(column, key);
        });
      });
      main?.querySelectorAll('[data-slot="skeleton"]').forEach((element) => {
        if (!visible(element)) return;
        let region = element;
        while (
          region.parentElement &&
          !(detailColumns.has(region) || contentRegions.has(region)) &&
          region.parentElement !== body &&
          !region.parentElement.matches('[data-page-header], [data-page-body]')
        )
          region = region.parentElement;
        const key =
          detailColumns.get(region) ??
          (region.closest('[data-page-header]') ? 'header' : (contentRegions.get(region) ?? 'content:-1'));
        (skeletons[key] ??= []).push(boxOf(element));
      });
      recorder.readShell(parts, skeletons);
      const currentHeaders = Array.from(document.querySelectorAll('main [data-page-header]')).filter(visible);
      return {
        parts,
        skeletons,
        rowCountDependentParts,
        headerRetained:
          headers.length === currentHeaders.length &&
          headers.every((header, index) => header === currentHeaders[index]),
      };
    };
  });
}

/** The rail and the phone's tab bar frame every page; their regions and links hold still while it loads. */
async function installShellReader(page: Page): Promise<void> {
  await page.evaluate(() => {
    const recorder = window.__skeletonGeometry;
    if (!recorder) throw new Error('Initialize the geometry recorder before installing its shell reader.');
    const { visible, boxOf } = recorder;
    recorder.readShell = (parts, skeletons) => {
      document.querySelectorAll('[data-shell-region]').forEach((region) => {
        if (!visible(region)) return;
        const key = `shell:${region.getAttribute('data-shell-region')}`;
        parts[key] = boxOf(region);
        Array.from(region.children).forEach((child, index) => {
          if (visible(child)) parts[`${key}:${index}`] = boxOf(child);
        });
        region.querySelectorAll('a[href]').forEach((link) => {
          if (!visible(link)) return;
          let linkKey = `${key}:link:${link.getAttribute('href')}`;
          while (parts[linkKey]) linkKey += '+';
          parts[linkKey] = boxOf(link);
        });
        region.querySelectorAll('[data-slot="skeleton"]').forEach((element) => {
          if (visible(element)) (skeletons[key] ??= []).push(boxOf(element));
        });
      });
    };
  });
}

/** Starts before the gesture and samples every painted frame, including intermediate Suspense fallbacks. */
export async function startSkeletonGeometry(page: Page): Promise<void> {
  await initializeRecorder(page);
  await installShellReader(page);
  await installFrameReader(page);
  await page.evaluate(() => {
    const recorder = window.__skeletonGeometry;
    if (!recorder) throw new Error('Install the geometry reader before sampling frames.');
    let handle = 0;
    let previous = '';
    const record = (): void => {
      const frame = recorder.read();
      const signature = JSON.stringify(frame);
      if (signature !== previous) recorder.frames.push(frame);
      previous = signature;
      handle = requestAnimationFrame(record);
    };
    recorder.stop = () => cancelAnimationFrame(handle);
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
