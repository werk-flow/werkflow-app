// Guards patches/next@<version>.patch (werk-flow/werkflow-planning#1266): next preloads a link whose
// newest visibility report says "visible". A slow device batches "hidden, visible"; unpatched, next
// walks that batch backwards and lets "hidden" cancel the preload. After an update of next: when this
// passes without the patch, delete the patch and this file. The file runs itself in a process of its
// own: next reads its environment while it loads, and module mocks would stay for the next test file.
import assert from 'node:assert/strict';
import { expect, mock, test } from 'bun:test';
import { z } from 'zod';

const FIXTURE_FLAG = 'VISIBLE_LINK_PRELOAD_FIXTURE';

type Report = { target: object; intersectionRatio: number };

const linksModule = z.object({
  mountLinkInstance: z.custom<(...values: unknown[]) => void>((value) => typeof value === 'function'),
});

async function runFixture(build: string): Promise<void> {
  /** The links whose preload stands. */
  const preloads = new Set<object>();
  let deliver: (reports: Report[]) => void = () => undefined;
  class ObserverStandIn {
    constructor(callback: (reports: Report[]) => void) {
      deliver = callback;
    }
    observe(): void {}
  }
  Object.assign(globalThis, { window: {}, IntersectionObserver: ObserverStandIn });

  // next's own files around the module under test: they need its bundler and a running router.
  const schedule = (key: object): object => {
    preloads.add(key);
    return key;
  };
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

  const { mountLinkInstance } = linksModule.parse(await import(`${build}/links.js`));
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
  assert.deepEqual([...preloads], [{ href: '/aufgaben' }, { href: '/auftraege/A-1' }]);
  deliver([
    { target: tasks, intersectionRatio: 1 },
    { target: tasks, intersectionRatio: 0 },
  ]);
  assert.deepEqual([...preloads], [{ href: '/auftraege/A-1' }]);
}

const fixture = process.env[FIXTURE_FLAG];
if (fixture) {
  await runFixture(fixture);
} else {
  test.each(['next/dist/client/components', 'next/dist/esm/client/components'])(
    '%s preloads a link by its newest visibility report',
    async (build) => {
      const child = Bun.spawn([process.execPath, import.meta.path], {
        cwd: `${import.meta.dir}/../..`,
        env: { ...process.env, NODE_ENV: 'production', [FIXTURE_FLAG]: build },
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
      expect(code, stderr).toBe(0);
    },
  );
}
