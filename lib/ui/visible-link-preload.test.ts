// Guards patches/next@<version>.patch (werk-flow/werkflow-planning#1266): next preloads a link whose
// newest visibility report says "visible". A slow device batches "hidden, visible"; unpatched, next
// walks that batch backwards and lets "hidden" cancel the preload. After an update of next: when this
// passes without the patch, delete the patch and this file.
import { afterAll, expect, mock, test } from 'bun:test';
import { z } from 'zod';

type Report = { target: object; intersectionRatio: number };

const linksModule = z.object({
  mountLinkInstance: z.custom<(...values: unknown[]) => void>((value) => typeof value === 'function'),
});

/** The links whose preload stands. */
const preloads = new Set<object>();
let deliver: (reports: Report[]) => void = () => undefined;

class ObserverStandIn {
  constructor(callback: (reports: Report[]) => void) {
    deliver = callback;
  }
  observe(): void {}
}

// next's own files around the module under test: they need its bundler and a running router.
const schedule = (key: object): object => {
  preloads.add(key);
  return key;
};
for (const build of ['next/dist/client/components', 'next/dist/esm/client/components']) {
  mock.module(`${build}/segment-cache/scheduler.js`, () => ({
    schedulePrefetchTask: schedule,
    reschedulePrefetchTask: schedule,
    cancelPrefetchTask: (task: object) => preloads.delete(task),
    isPrefetchTaskDirty: () => false,
  }));
  mock.module(`${build}/segment-cache/cache-key.js`, () => ({
    createCacheKey: (href: string) => ({ href }),
  }));
  mock.module(`${build}/app-router-instance.js`, () => ({
    getCurrentAppRouterState: () => ({ nextUrl: null, root: null }),
  }));
  mock.module(`${build}/app-router-utils.js`, () => ({ createPrefetchURL: (href: string) => ({ href }) }));
}

// next reads these when its module loads and on each report.
const names = ['window', 'IntersectionObserver'] as const;
const before = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
const mode = process.env.NODE_ENV;
Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
Object.defineProperty(globalThis, 'IntersectionObserver', { configurable: true, value: ObserverStandIn });
Object.assign(process.env, { NODE_ENV: 'production' });
afterAll(() => {
  Object.assign(process.env, { NODE_ENV: mode });
  names.forEach((name, index) => {
    const descriptor = before[index];
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  });
});

test.each(['next/dist/client/components/links.js', 'next/dist/esm/client/components/links.js'])(
  '%s preloads a link by its newest visibility report',
  async (path) => {
    preloads.clear();
    const { mountLinkInstance } = linksModule.parse(await import(path));
    const mount = (href: string): object => {
      const target = {};
      mountLinkInstance(target, href, null, null, true, () => undefined, null);
      return target;
    };
    const [tasks, job] = [mount('/aufgaben'), mount('/auftraege/A-1')];
    deliver([
      { target: job, intersectionRatio: 1 },
      { target: tasks, intersectionRatio: 0 },
      { target: tasks, intersectionRatio: 1 },
    ]);
    expect([...preloads]).toEqual([{ href: '/aufgaben' }, { href: '/auftraege/A-1' }]);
    deliver([
      { target: tasks, intersectionRatio: 1 },
      { target: tasks, intersectionRatio: 0 },
    ]);
    expect([...preloads]).toEqual([{ href: '/auftraege/A-1' }]);
  },
);
