import { expect, test } from '@playwright/test';
import { changingSkeletons, frameBreaches } from '../../lib/testing/skeleton-geometry/geometry';
import {
  readSkeletonGeometry,
  startSkeletonGeometry,
  stopSkeletonGeometry,
} from '../../lib/testing/skeleton-geometry/recorder';
import { nextFrames } from '../audit/support/layout-measure';

// Planted-defect proof. Plain markup isolates the measurement from product data and rendering.
test('loading geometry catches moved columns, intermediate fallbacks and a replaced tab header', async ({
  page,
}) => {
  await page.setContent(`<main><header data-page-header style="height:48px">Aufträge</header>
    <div data-page-body><div data-slot="card"><div class="@container/detail"><section style="display:grid;grid-template-columns:1fr 1fr">
      <div data-slot="card"><div data-slot="skeleton" style="width:100px;height:20px"></div></div>
      <div data-slot="card"><div data-slot="skeleton" style="width:100px;height:20px"></div></div>
    </section></div></div></div></main>`);
  await startSkeletonGeometry(page);
  await nextFrames(page);
  const loading = await readSkeletonGeometry(page);
  await page
    .getByRole('main')
    .locator('section')
    .evaluate((element) => {
      element.style.gridTemplateColumns = '1fr 3fr';
    });
  await nextFrames(page);
  const moved = await readSkeletonGeometry(page);
  expect(frameBreaches(loading, moved)).toContain('detail:0:0');
  await page
    .getByRole('main')
    .locator('section')
    .evaluate((element) => {
      element.style.gridTemplateColumns = '1fr 1fr';
    });
  await nextFrames(page);
  expect(frameBreaches(loading, await readSkeletonGeometry(page))).toEqual([]);
  expect(changingSkeletons(await stopSkeletonGeometry(page))).toContain('content:0');
  await page
    .getByRole('main')
    .locator('[data-page-header]')
    .evaluate((element) => {
      element.replaceWith(element.cloneNode(true));
    });
  expect((await readSkeletonGeometry(page)).headerRetained).toBe(false);
});

test('loading geometry ignores the number of loaded list rows', async ({ page }) => {
  await page.setContent(`<main><div data-page-body style="height:300px"><div>
    <div data-slot="list-row">Erster Auftrag</div><div data-slot="list-row">Zweiter Auftrag</div>
  </div></div></main>`);
  await startSkeletonGeometry(page);
  const before = await readSkeletonGeometry(page);
  await page
    .getByRole('main')
    .locator('[data-slot="list-row"]')
    .filter({ hasText: 'Zweiter Auftrag' })
    .evaluate((element) => element.remove());
  await nextFrames(page);
  expect(frameBreaches(before, await readSkeletonGeometry(page))).toEqual([]);
  await stopSkeletonGeometry(page);
});

test('held route requests complete before their interceptor is removed', async ({ page }) => {
  const { createServer } = await import('node:http');
  const { Interception } = await import('../audit/support/acceptance-interception');
  const { stateCapturePlan } = await import('../audit/support/acceptance-state-plan');
  let received = 0;
  const server = createServer((request, response) => {
    if (request.url === '/api/rows') {
      received += 1;
      response.end('Geladen');
    } else {
      response.setHeader('content-type', 'text/html');
      response.end(
        `<button onclick="fetch('/api/rows', {headers:{rsc:'1','next-router-state-tree':'[]'}}).then(r=>r.text()).then(text=>this.textContent=text).catch(()=>this.textContent='Fehler')">Laden</button>`,
      );
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  let release: (() => Promise<void>) | undefined;
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('The controlled HTTP fixture has no port.');
    await page.goto(`http://127.0.0.1:${address.port}`);
    const interception = new Interception(page, stateCapturePlan('loading', 'page'), '/api/rows');
    await interception.install();
    release = () => interception.release();
    await interception.arm();
    await page.getByRole('button', { name: 'Laden', exact: true }).click();
    await expect.poll(() => interception.heldNavigations()).toBe(1);
    expect(received).toBe(0);
    await interception.resume();
    await expect(page.getByRole('button', { name: 'Geladen', exact: true })).toBeVisible();
    expect(received).toBe(1);
  } finally {
    await release?.();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
