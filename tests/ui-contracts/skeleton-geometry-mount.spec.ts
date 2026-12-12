import { expect, test } from '@playwright/test';
import {
  startSkeletonGeometry,
  readSkeletonGeometry,
  stopSkeletonGeometry,
} from '../../lib/testing/skeleton-geometry/recorder';
import { skeletonEvidence } from '../../lib/testing/skeleton-geometry/evidence';
import { nextFrames } from '../audit/support/layout-measure';
import { Interception } from '../audit/support/acceptance-interception';
import { stateCapturePlan } from '../audit/support/acceptance-state-plan';

function fallback(source: 'server' | 'code', name: string): string {
  return `<div role="article" aria-label="${name}" data-slot="skeleton" data-fallback-source="${source}" style="width:100px;height:100px"></div>`;
}

test('server provenance belongs only to context-tagged skeleton elements', async ({ page }) => {
  await page.setContent(`<main><header data-page-header>Übersicht</header><div data-page-body>
    ${fallback('server', 'Optional')}
    <article aria-label="Fest" style="width:100px;height:100px"><div data-slot="skeleton" style="width:100px;height:20px"></div></article>
  </div></main>`);
  await startSkeletonGeometry(page);
  await nextFrames(page);
  const server = await readSkeletonGeometry(page);
  expect(server.serverFallbackParts).toEqual(['content:0']);
  expect(server.serverFallbackNodes).toEqual(server.skeletonNodes?.['content:0']);
  await page.getByRole('article', { name: 'Optional', exact: true }).evaluate((element) => {
    element.outerHTML =
      '<article aria-label="Optional" style="width:300px;height:100px"><div data-slot="skeleton" style="width:300px;height:20px"></div></article>';
  });
  await page.getByRole('article', { name: 'Fest', exact: true }).evaluate((element) => {
    element.setAttribute('style', 'width:300px;height:100px');
    element.querySelector('[data-slot="skeleton"]')?.setAttribute('style', 'width:300px;height:20px');
  });
  await nextFrames(page);
  await page
    .getByRole('main')
    .getByRole('article')
    .evaluateAll((elements) => {
      for (const element of elements) element.textContent = 'Bereit';
    });
  await nextFrames(page);
  const ready = await readSkeletonGeometry(page);
  const frames = await stopSkeletonGeometry(page);
  const evidence = skeletonEvidence({ loading: server, ready, frames, missingFrame: true, tab: false });
  expect(evidence.mayAppear).toEqual(['geometry:content:0', 'replacement:content:0']);
  expect(evidence.breaches).toContain('geometry:content:1');
  expect(evidence.breaches).toContain('replacement:content:1');
});

test('initial server and code mounts register their reads before an individual response is released', async ({
  page,
}) => {
  const { createServer } = await import('node:http');
  const received: string[] = [];
  const body = `<main><header data-page-header>Übersicht</header><div data-page-body>${fallback('server', 'Erster')}</div></main>
    <button onclick="fetch('/api/earlier').then(r=>r.text()).then(text=>{
      document.querySelector('[aria-label=Erster]').textContent=text;
      requestAnimationFrame(()=>document.querySelector('main').dataset.firstPaint='true');
    })">Lesen</button>`;
  const server = createServer((request, response) => {
    response.setHeader('content-type', 'text/html');
    if (request.url?.startsWith('/api/')) received.push(request.url);
    response.end(request.url?.startsWith('/api/') ? 'Bereit' : body);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  let interception: Interception | undefined;
  let draining: Promise<void> | undefined;
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('The mount fixture has no HTTP port.');
    await page.goto(`http://127.0.0.1:${address.port}`);
    interception = new Interception(page, stateCapturePlan('loading', 'tab'), '/');
    await interception.install();
    await interception.arm();
    await startSkeletonGeometry(page);
    await page.evaluate(() => {
      const read = window.__mountFallbacks;
      if (!read) throw new Error('Install the mount observer before observing its pending getter.');
      window.__mountFallbacks = () => {
        const state = read();
        return {
          ...state,
          get pending() {
            const main = document.querySelector('main');
            if (main)
              main.dataset.mountObserved =
                document.querySelector('[data-fallback-source]')?.getAttribute('data-fallback-source') ??
                'none';
            return state.pending;
          },
        };
      };
    });
    const requested = page.waitForRequest('**/api/earlier');
    await page.getByRole('button', { name: 'Lesen', exact: true }).click();
    await requested;
    draining = interception.resumeInOrder();
    const root = page.getByRole('main');
    await expect(root).toHaveAttribute('data-mount-observed', 'server');
    expect(received).toEqual([]);
    await page.evaluate(
      (code) => {
        document
          .querySelectorAll('[data-fallback-source]')
          .forEach((element) => element.removeAttribute('data-fallback-source'));
        document.querySelector('[data-page-body]')?.insertAdjacentHTML('beforeend', code);
      },
      fallback('code', 'Zweiter'),
    );
    await expect(root).toHaveAttribute('data-mount-observed', 'code');
    expect(received).toEqual([]);
    await page.evaluate(() => {
      document
        .querySelectorAll('[data-fallback-source]')
        .forEach((element) => element.removeAttribute('data-fallback-source'));
      void fetch('/api/later')
        .then((response) => response.text())
        .then((text) => {
          const main = document.querySelector('main');
          if (!main) throw new Error('The mounted page is present.');
          main.dataset.secondObservedPaint = main.dataset.firstPaint ?? 'false';
          const region = main.querySelector('[aria-label=Zweiter]');
          if (region) region.textContent = text;
        });
    });
    await draining;
    await expect(page.getByRole('main')).toHaveAttribute('data-second-observed-paint', 'true');
    expect(received).toEqual(['/api/earlier', '/api/later']);
    await stopSkeletonGeometry(page);
  } finally {
    await page
      .getByRole('main')
      .locator('[data-fallback-source]')
      .evaluateAll((markers) =>
        markers.forEach((element) => element.removeAttribute('data-fallback-source')),
      );
    await draining;
    await interception?.release();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test('fallback observation leaves structural spacing unchanged', async ({ page }) => {
  await page.setContent(`<style>section{display:flex;flex-direction:column;width:100px}
    section>:not(:last-child){margin-block-end:24px}</style><main>
    <section aria-label="Ohne Beobachtung"><article style="height:100px;width:100px"></article></section>
    <section aria-label="Mit Beobachtung">${fallback('server', 'Bereich')}</section>
  </main>`);
  const control = await page.getByRole('region', { name: 'Ohne Beobachtung', exact: true }).boundingBox();
  const observed = await page.getByRole('region', { name: 'Mit Beobachtung', exact: true }).boundingBox();
  expect(
    observed?.height,
    'Mount observation preserves the parent spacing, including :last-child rules',
  ).toBe(control?.height);
});
