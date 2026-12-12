import { expect, test } from '@playwright/test';
import {
  changingSkeletons,
  movedSkeletons,
  frameBreaches,
  skeletonFrameBreaches,
} from '../../lib/testing/skeleton-geometry/geometry';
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
  expect(changingSkeletons(await stopSkeletonGeometry(page))).toContain('detail:0:1');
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

test('a lone leaf region measures width and height', async ({ page }) => {
  await page.setContent(`<main><div data-page-body style="width:800px;height:300px">
    <section style="width:300px;height:100px">Inhalt</section>
  </div></main>`);
  await startSkeletonGeometry(page);
  const before = await readSkeletonGeometry(page);
  await page
    .getByRole('main')
    .locator('section')
    .evaluate((element) => {
      element.style.width = '600px';
    });
  expect(frameBreaches(before, await readSkeletonGeometry(page))).toContain('content:0');
  await page
    .getByRole('main')
    .locator('section')
    .evaluate((element) => {
      element.style.width = '300px';
      element.style.height = '200px';
    });
  expect(frameBreaches(before, await readSkeletonGeometry(page))).toContain('content:0');
  await stopSkeletonGeometry(page);
});

test('detail columns can finish independently without replacing another column skeleton', async ({
  page,
}) => {
  await page.setContent(`<main><div data-page-body><div class="@container/detail">
    <section style="display:grid;grid-template-columns:1fr 1fr">
      <article aria-label="Links"><div data-slot="skeleton" style="width:100px;height:20px"></div></article>
      <article aria-label="Rechts"><div data-slot="skeleton" style="width:100px;height:20px"></div></article>
    </section>
  </div></div></main>`);
  await startSkeletonGeometry(page);
  await nextFrames(page);
  const before = await readSkeletonGeometry(page);
  await page.getByRole('article', { name: 'Links', exact: true }).evaluate((element) => {
    element.textContent = 'Bereit';
  });
  await nextFrames(page);
  const ready = await readSkeletonGeometry(page);
  expect(ready.skeletons['detail:0:1']).toEqual(before.skeletons['detail:0:1']);
  expect(changingSkeletons(await stopSkeletonGeometry(page))).toEqual([]);
});

test('a tab retains its visible header throughout the transition', async ({ page }) => {
  await page.setContent(
    '<main><header data-page-header style="height:48px">Aufträge</header><div data-page-body>Inhalt</div></main>',
  );
  await startSkeletonGeometry(page);
  await nextFrames(page);
  await page
    .getByRole('main')
    .locator('header')
    .evaluate((element) => {
      element.setAttribute('hidden', '');
    });
  await nextFrames(page);
  await page
    .getByRole('main')
    .locator('header')
    .evaluate((element) => {
      element.removeAttribute('hidden');
    });
  await nextFrames(page);
  await page
    .getByRole('main')
    .locator('header')
    .evaluate((element) => {
      element.style.opacity = '0';
    });
  await nextFrames(page);
  expect((await readSkeletonGeometry(page)).headerRetained).toBe(false);
  await page
    .getByRole('main')
    .locator('header')
    .evaluate((element) => {
      element.style.opacity = '';
    });
  await nextFrames(page);
  const frames = await stopSkeletonGeometry(page);
  expect(frames.some((frame) => !frame.headerRetained)).toBe(true);
  expect((await readSkeletonGeometry(page)).headerRetained).toBe(true);
});

test('separate theme recordings do not compare one theme skeleton with the other', async ({ page }) => {
  await page.setContent(`<style>[data-slot="skeleton"]{width:100px;height:20px}
    @media(prefers-color-scheme:dark){[data-slot="skeleton"]{width:150px}}</style>
    <main><div data-page-body><div data-slot="skeleton"></div></div></main>`);
  const widths: number[] = [];
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await startSkeletonGeometry(page);
    await nextFrames(page);
    const frame = await readSkeletonGeometry(page);
    widths.push(...Object.values(frame.skeletons).flatMap((boxes) => boxes.map((box) => box.width)));
    expect(changingSkeletons(await stopSkeletonGeometry(page))).toEqual([]);
  }
  expect(widths).toEqual([100, 150]);
});

test('a default-tab recording starts from another settled tab', async ({ page }) => {
  const { leaveSelectedGeometryTab } = await import('../audit/support/geometry-tab');
  await page.setContent(`<main data-transitions="0"><div role="tablist">
    <button role="tab" data-slot="tabs-trigger" data-value="all" data-state="active">Alle</button>
    <button role="tab" data-slot="tabs-trigger" data-value="orders" data-state="inactive">Bestellungen</button>
    </div><div data-page-body>Inhalt</div></main><script>
    document.querySelectorAll('[role="tab"]').forEach(tab => tab.onclick = () => {
      document.querySelectorAll('[role="tab"]').forEach(other => other.dataset.state = other === tab ? 'active' : 'inactive');
      const main = document.querySelector('main'); main.dataset.transitions = String(Number(main.dataset.transitions) + 1);
    });</script>`);
  const main = page.getByRole('main');
  await leaveSelectedGeometryTab(page, 'all', 375);
  await expect(main).toHaveAttribute('data-transitions', '1');
  await leaveSelectedGeometryTab(page, 'all', 375);
  await expect(main).toHaveAttribute('data-transitions', '1');
  await startSkeletonGeometry(page);
  await main.getByRole('tab', { name: 'Alle', exact: true }).click();
  await nextFrames(page);
  await expect(main).toHaveAttribute('data-transitions', '2');
  expect((await readSkeletonGeometry(page)).headerRetained).toBe(true);
  await stopSkeletonGeometry(page);
});

test('the first skeleton painted after resume must match the settled region', async ({ page }) => {
  await page.setContent(`<main><header data-page-header style="height:48px">Aufträge</header>
    <div data-page-body style="width:800px;height:300px"><aside hidden>Ausgeblendet</aside>
    <article style="width:300px;height:20px">Bereit</article><section>Einleitung</section></div></main>`);
  await startSkeletonGeometry(page);
  const loading = await readSkeletonGeometry(page);
  await page
    .getByRole('main')
    .locator('article')
    .evaluate((element) => {
      element.setAttribute('data-slot', 'skeleton');
      element.style.width = '100px';
    });
  await nextFrames(page);
  await page
    .getByRole('main')
    .locator('article')
    .evaluate((element) => {
      element.removeAttribute('data-slot');
      element.style.width = '300px';
    });
  await nextFrames(page);
  const ready = await readSkeletonGeometry(page);
  const frames = await stopSkeletonGeometry(page);
  expect(frameBreaches(loading, ready)).toEqual([]);
  expect(changingSkeletons(frames)).toEqual([]);
  expect(skeletonFrameBreaches(frames, ready)).toContain('content:0');
});

test('independent sibling cards can settle while the surviving skeletons move together', async ({ page }) => {
  await page.setContent(`<main><div data-page-body><div data-slot="card">
    <article aria-label="Erster Bereich" style="height:100px"><div data-slot="skeleton" style="width:100px;height:20px"></div></article>
    <article aria-label="Zweiter Bereich"><div data-slot="skeleton" style="width:100px;height:20px"></div>
      <div data-slot="skeleton" style="width:150px;height:20px"></div></article>
  </div></div></main>`);
  await startSkeletonGeometry(page);
  await nextFrames(page);
  const before = await readSkeletonGeometry(page);
  await page.getByRole('article', { name: 'Erster Bereich', exact: true }).evaluate((element) => {
    element.textContent = 'Bereit';
    element.style.height = '180px';
  });
  await nextFrames(page);
  const after = await readSkeletonGeometry(page);
  expect(after.skeletonNodes?.['content:0']).toEqual(before.skeletonNodes?.['content:0']?.slice(1));
  expect(changingSkeletons([before, after])).toEqual([]);
  expect(movedSkeletons([before, after])).toEqual(['content:0']);
  await page
    .getByRole('article', { name: 'Zweiter Bereich', exact: true })
    .locator('[data-slot="skeleton"]')
    .evaluateAll((elements) => {
      for (const element of elements) element.setAttribute('style', 'width:200px;height:20px');
    });
  await nextFrames(page);
  expect(changingSkeletons(await stopSkeletonGeometry(page))).toEqual(['content:0']);
});

const ORDERED_READ_FIXTURE = `<main><header data-page-header>Aufträge</header><div data-page-body></div></main>
<button onclick="fetch('/api/render',{headers:{rsc:'1','next-router-state-tree':'[]'}}).then(r=>r.text()).then(html=>{
  const main=document.querySelector('main'); main.querySelector('[data-page-body]').innerHTML=html;
  fetch('/api/earlier').then(r=>r.text()).then(text=>{
    const region=main.querySelector('[aria-label=Erster]'); region.textContent=text; region.style.height='172px';
    requestAnimationFrame(()=>main.dataset.firstPaint='true');
  });
  fetch('/api/later').then(r=>r.text()).then(text=>{
    main.dataset.secondObservedPaint=main.dataset.firstPaint??'false';
    main.querySelector('[aria-label=Zweiter]').textContent=text;
  });
})">Bereiche laden</button>`;

test('ordered reads paint an earlier sibling before releasing a later read introduced by navigation', async ({
  page,
}) => {
  const { createServer } = await import('node:http');
  const { Interception } = await import('../audit/support/acceptance-interception');
  const { stateCapturePlan } = await import('../audit/support/acceptance-state-plan');
  const received: string[] = [];
  const server = createServer((request, response) => {
    response.setHeader('content-type', 'text/html');
    if (request.url?.startsWith('/api/')) received.push(request.url);
    if (request.url === '/api/render') {
      response.end(`<div data-slot="card"><article aria-label="Erster" style="height:100px">
        <div data-slot="skeleton" style="width:100px;height:20px"></div></article>
        <article aria-label="Zweiter"><div data-slot="skeleton" style="width:100px;height:20px"></div></article></div>`);
    } else response.end(request.url?.startsWith('/api/') ? 'Bereit' : ORDERED_READ_FIXTURE);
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
    const interception = new Interception(page, stateCapturePlan('loading', 'page'), '/api/render');
    await interception.install();
    release = () => interception.release();
    await interception.arm();
    await startSkeletonGeometry(page);
    await page.getByRole('button', { name: 'Bereiche laden', exact: true }).click();
    await expect.poll(() => interception.heldNavigations()).toBe(1);
    expect(received).toEqual([]);
    await interception.resumeInOrder();
    const main = page.getByRole('main');
    await expect(main).toHaveAttribute('data-second-observed-paint', 'true');
    expect(received).toEqual(['/api/render', '/api/earlier', '/api/later']);
    const frames = await stopSkeletonGeometry(page);
    expect(changingSkeletons(frames)).toEqual([]);
    expect(movedSkeletons(frames)).toContain('content:0');
  } finally {
    await release?.();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
