import { expect, test, type Page } from '@playwright/test';
import { frameBreaches, skeletonFrameBreaches } from '../../lib/testing/skeleton-geometry/geometry';
import {
  readSkeletonGeometry,
  startSkeletonGeometry,
  stopSkeletonGeometry,
} from '../../lib/testing/skeleton-geometry/recorder';
import { nextFrames } from '../audit/support/layout-measure';
import { switchScheme } from '../../lib/testing/scheme';

// Planted-defect proof. Plain markup isolates the measurement from product data and rendering.
test('loading geometry catches moved columns and a replaced tab header', async ({ page }) => {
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
  await stopSkeletonGeometry(page);
  await page
    .getByRole('main')
    .locator('[data-page-header]')
    .evaluate((element) => {
      element.replaceWith(element.cloneNode(true));
    });
  expect((await readSkeletonGeometry(page)).headerRetained).toBe(false);
});

// The rail and the tab bar frame every page: an item that comes late or moves breaks the frame.
test('loading geometry catches a rail link that comes late and a rail region that moves', async ({
  page,
}) => {
  await page.setContent(`<aside data-shell-region="rail" style="width:248px;height:600px">
      <div role="banner" style="height:32px">Logo</div>
      <nav style="height:400px"><a href="/aufgaben" style="display:block;height:30px">Aufgaben</a></nav>
    </aside>
    <main><div data-page-body><div data-slot="skeleton" style="width:100px;height:20px"></div></div></main>`);
  await startSkeletonGeometry(page);
  await nextFrames(page);
  const loading = await readSkeletonGeometry(page);
  await page.getByRole('navigation').evaluate((nav) => {
    nav.insertAdjacentHTML('beforeend', '<a href="/kunden" style="display:block;height:30px">Kunden</a>');
  });
  await nextFrames(page);
  expect(frameBreaches(loading, await readSkeletonGeometry(page))).toEqual(['shell:rail:link:/kunden']);
  await page.getByRole('banner').evaluate((logo) => {
    logo.style.height = '48px';
  });
  await nextFrames(page);
  await page
    .getByRole('main')
    .locator('[data-slot="skeleton"]')
    .evaluate((element) => element.removeAttribute('data-slot'));
  await nextFrames(page);
  await page.getByRole('banner').evaluate((logo) => {
    logo.style.height = '32px';
  });
  await nextFrames(page);
  const ready = await readSkeletonGeometry(page);
  const frames = await stopSkeletonGeometry(page);
  expect(skeletonFrameBreaches(frames, ready).sort()).toEqual([
    'shell:rail:0',
    'shell:rail:1',
    'shell:rail:link:/aufgaben',
    'shell:rail:link:/kunden',
  ]);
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

test('the facts track takes its height from the rows beside it, but keeps its place and width', async ({
  page,
}) => {
  await page.setContent(`<main><div data-page-body style="height:300px"><p>Eingang</p><div class="@container/detail">
    <section style="display:grid;grid-template-columns:200px 1fr">
      <div class="record-track">Rechnungsdaten</div>
      <article><div data-slot="list-row" style="height:40px">Hochgeladen</div></article>
    </section>
  </div></div></main>`);
  await startSkeletonGeometry(page);
  const before = await readSkeletonGeometry(page);
  const main = page.getByRole('main');
  await main.locator('[data-slot="list-row"]').evaluate((element) => {
    element.style.height = '80px';
  });
  expect(frameBreaches(before, await readSkeletonGeometry(page))).toEqual([]);
  await main.locator('section').evaluate((element) => {
    element.style.gridTemplateColumns = '240px 1fr';
  });
  expect(frameBreaches(before, await readSkeletonGeometry(page))).toContain('detail:0:0');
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
    await interception.release();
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

const LIVE_READERS_FIXTURE = `<script>
  const reads = { sent: 0, answered: 0, stopped: false };
  window.reads = reads;
  const read = () => {
    if (reads.stopped) return;
    reads.sent += 1;
    fetch('/api/live?' + reads.sent).then((response) => response.text()).then(() => {
      reads.answered += 1;
      read();
    });
  };
  for (let reader = 0; reader < 8; reader += 1) read();
</script>`;

function liveReads(page: Page): Promise<{ sent: number; answered: number }> {
  return page.evaluate(() => {
    const reads: unknown = Reflect.get(window, 'reads');
    if (typeof reads !== 'object' || reads === null) throw new Error('The live readers did not start.');
    return { sent: Number(Reflect.get(reads, 'sent')), answered: Number(Reflect.get(reads, 'answered')) };
  });
}

// Reads start at any moment, as a live view's do: each removed route lands
// among them, so a read that starts while its route goes is covered. Twelve
// rounds of `install`, each ended by the removal it returns.
async function expectEveryReadAnswered(
  page: Page,
  install: () => Promise<() => Promise<void>>,
): Promise<void> {
  const { createServer } = await import('node:http');
  let received = 0;
  const server = createServer((request, response) => {
    if (request.url?.startsWith('/api/live')) {
      received += 1;
      response.end('Bereit');
    } else {
      response.setHeader('content-type', 'text/html');
      response.end(LIVE_READERS_FIXTURE);
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('The controlled HTTP fixture has no port.');
    await page.goto(`http://127.0.0.1:${address.port}`);
    for (let round = 0; round < 12; round += 1) {
      const remove = await install();
      const before = received;
      await expect
        .poll(() => received, { message: 'reads pass while the route is installed' })
        .toBeGreaterThan(before);
      await remove();
    }
    await page.evaluate(() => Reflect.set(Reflect.get(window, 'reads'), 'stopped', true));
    await expect
      .poll(
        async () => {
          const { sent, answered } = await liveReads(page);
          return sent - answered;
        },
        { message: 'every read sent across the installs and removals is answered' },
      )
      .toBe(0);
    expect((await liveReads(page)).sent, 'every answered read reached the server').toBe(received);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

test('every read that starts while a capture installs or releases its interception reaches the server', async ({
  page,
}) => {
  const { Interception } = await import('../audit/support/acceptance-interception');
  const { stateCapturePlan } = await import('../audit/support/acceptance-state-plan');
  await expectEveryReadAnswered(page, async () => {
    const interception = new Interception(page, stateCapturePlan('loading', 'page'), '/api/held');
    await interception.install();
    return () => interception.release();
  });
});

// A page whose code file is lost this way stays on its skeleton until a reload.
test('every read that starts while a test removes its own route reaches the server', async ({ page }) => {
  await expectEveryReadAnswered(page, async () => {
    await page.route('**/api/held', (route) => route.continue());
    return () => page.unroute('**/api/held');
  });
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

test('detail columns key their skeletons by column, so one finishes while the other keeps its region', async ({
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
  await stopSkeletonGeometry(page);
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
    await switchScheme(page, colorScheme);
    await startSkeletonGeometry(page);
    await nextFrames(page);
    const frame = await readSkeletonGeometry(page);
    widths.push(...Object.values(frame.skeletons).flatMap((boxes) => boxes.map((box) => box.width)));
    await stopSkeletonGeometry(page);
  }
  expect(widths).toEqual([100, 150]);
});

test('a default-tab recording starts from another settled tab', async ({ page }) => {
  const { prepareGeometryTab } = await import('../audit/support/geometry-tab');
  await page.setContent(`<main data-transitions="0"><div role="tablist">
    <button role="tab" data-slot="tabs-trigger" data-value="all" data-state="active">Alle</button>
    <button role="tab" data-slot="tabs-trigger" data-value="orders" data-state="inactive">Bestellungen</button>
    </div><div data-page-body>Inhalt</div></main><script>
    document.querySelectorAll('[role="tab"]').forEach(tab => tab.onclick = () => {
      document.querySelectorAll('[role="tab"]').forEach(other => other.dataset.state = other === tab ? 'active' : 'inactive');
      const main = document.querySelector('main'); main.dataset.transitions = String(Number(main.dataset.transitions) + 1);
    });</script>`);
  const main = page.getByRole('main');
  await prepareGeometryTab(page, '/inventar', 'all', 375);
  await expect(main).toHaveAttribute('data-transitions', '1');
  const target = await prepareGeometryTab(page, '/inventar', 'all', 375);
  await expect(main).toHaveAttribute('data-transitions', '1');
  await startSkeletonGeometry(page);
  await target.click();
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
  expect(skeletonFrameBreaches(frames, ready)).toContain('content:0');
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
    await page.getByRole('button', { name: 'Bereiche laden', exact: true }).click();
    await expect.poll(() => interception.heldNavigations()).toBe(1);
    expect(received).toEqual([]);
    await interception.resumeInOrder();
    const main = page.getByRole('main');
    await expect(main).toHaveAttribute('data-second-observed-paint', 'true');
    expect(received).toEqual(['/api/render', '/api/earlier', '/api/later']);
  } finally {
    await release?.();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
