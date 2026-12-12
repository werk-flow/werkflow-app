import type { Page } from '@playwright/test';
import type { LoadingFrame } from './geometry';
import { installMountFallbackObserver } from './mount-fallbacks';

type Recorder = {
  frames: LoadingFrame[];
  headers: Element[];
  visible: (element: Element) => boolean;
  boxOf: (element: Element) => LoadingFrame['parts'][string];
  nodeOf: (element: Element) => number;
  regions: () => {
    body: Element | null;
    content: Map<Element, string>;
    detail: Map<Element, string>;
  };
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
    const boxOf = (element: Element) => {
      const box = element.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    };
    const nodes = new WeakMap<Element, number>();
    let nextNode = 0;
    window.__skeletonGeometry = {
      frames: [],
      headers: Array.from(document.querySelectorAll('main [data-page-header]')).filter(visible),
      visible,
      boxOf,
      nodeOf: (element) => {
        let node = nodes.get(element);
        if (node === undefined) nodes.set(element, (node = nextNode++));
        return node;
      },
      regions: () => {
        throw new Error('The region reader is not installed yet.');
      },
      stop: () => undefined,
      read: () => {
        throw new Error('The geometry reader is not installed yet.');
      },
    };
  });
}

async function installRegionReader(page: Page): Promise<void> {
  await page.evaluate(() => {
    const recorder = window.__skeletonGeometry;
    if (!recorder) throw new Error('Initialize the recorder before its region reader.');
    const { visible } = recorder;
    recorder.regions = () => {
      const main = document.querySelector('main');
      // A transparent single wrapper is not a region. Compare the boxes of the
      // actual content columns, rather than a full-width wrapper hiding drift.
      let body = main?.querySelector('[data-page-body]') ?? null;
      const children = (element: Element | null): Element[] =>
        Array.from(element?.children ?? []).filter(visible);
      let child = children(body).length === 1 ? children(body)[0] : undefined;
      while (
        child &&
        children(child).length > 0 &&
        !child.matches('[data-slot="skeleton"], table, [data-slot="card"]') &&
        !child.querySelector(':scope > [data-slot="list-row"]')
      ) {
        body = child;
        child = children(body).length === 1 ? children(body)[0] : undefined;
      }
      const content = new Map(
        Array.from(body?.children ?? [])
          .filter(visible)
          .map((element, index) => [element, `content:${index}`]),
      );
      const detail = new Map<Element, string>();
      main?.querySelectorAll('[class~="@container/detail"] > *').forEach((grid, index) => {
        Array.from(grid.children).forEach((column, at) => {
          if (visible(column)) detail.set(column, `detail:${index}:${at}`);
        });
      });
      return { body, content, detail };
    };
  });
}

async function installFrameReader(page: Page): Promise<void> {
  await page.evaluate(() => {
    const recorder = window.__skeletonGeometry;
    if (!recorder) throw new Error('Initialize the geometry recorder before installing its reader.');
    const { visible, boxOf, headers, nodeOf } = recorder;
    recorder.read = (): LoadingFrame => {
      const mounts = window.__mountFallbacks?.();
      if (!mounts) throw new Error('Install mount provenance before recording geometry.');
      const fromServer = (element: Element): boolean =>
        mounts.serverElements.some((root) => root === element || root.contains(element));
      const parts: LoadingFrame['parts'] = {};
      const skeletons: LoadingFrame['skeletons'] = {};
      const skeletonNodes: Record<string, number[]> = {};
      const rowCountDependentParts: string[] = [];
      const serverFallbackParts: string[] = [];
      const uncertainServerParts: string[] = [];
      const serverFallbackNodes: number[] = [];
      const contentPart = (key: string, element: Element): void => {
        parts[key] = boxOf(element);
        if (fromServer(element)) serverFallbackParts.push(key);
        else if (mounts.serverElements.some((root) => element.contains(root))) uncertainServerParts.push(key);
        if (
          element.matches('table, [data-slot="list-row"]') ||
          element.querySelector('table, [data-slot="list-row"]')
        )
          rowCountDependentParts.push(key);
      };
      const main = document.querySelector('main');
      for (const selector of ['[data-page-header]', '[data-page-body]', '[data-scroll-region="area-nav"]']) {
        main?.querySelectorAll(selector).forEach((element, index) => {
          if (!visible(element)) return;
          const key = `${selector}:${index}`;
          parts[key] = boxOf(element);
          if (fromServer(element)) serverFallbackParts.push(key);
          else if (mounts.serverElements.some((root) => element.contains(root)))
            uncertainServerParts.push(key);
        });
      }
      const { body, content: contentRegions, detail: detailColumns } = recorder.regions();
      for (const [element, key] of [...contentRegions, ...detailColumns]) contentPart(key, element);
      main?.querySelectorAll('[data-slot="skeleton"]').forEach((element) => {
        if (!visible(element)) return;
        let region = element;
        while (
          region.parentElement &&
          !detailColumns.has(region) &&
          region.parentElement !== body &&
          !region.parentElement.matches('[data-page-header], [data-page-body]')
        )
          region = region.parentElement;
        const key =
          detailColumns.get(region) ??
          (region.closest('[data-page-header]') ? 'header' : (contentRegions.get(region) ?? 'content:-1'));
        (skeletons[key] ??= []).push(boxOf(element));
        const node = nodeOf(element);
        (skeletonNodes[key] ??= []).push(node);
        if (fromServer(element)) serverFallbackNodes.push(node);
      });
      const currentHeaders = Array.from(document.querySelectorAll('main [data-page-header]')).filter(visible);
      return {
        parts,
        skeletons,
        skeletonNodes,
        rowCountDependentParts,
        serverFallbackParts,
        uncertainServerParts,
        serverFallbackNodes,
        incompleteFallback: mounts.incomplete,
        headerRetained:
          headers.length === currentHeaders.length &&
          headers.every((header, index) => header === currentHeaders[index]),
      };
    };
  });
}

/** Starts before the gesture and samples every painted frame, including intermediate Suspense fallbacks. */
export async function startSkeletonGeometry(page: Page): Promise<void> {
  await installMountFallbackObserver(page);
  await initializeRecorder(page);
  await installRegionReader(page);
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
