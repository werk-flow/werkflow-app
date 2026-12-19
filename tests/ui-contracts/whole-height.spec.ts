import { expect, test, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { atWholeHeight } from '../audit/support/whole-height';

// The whole-height phone capture (tests/audit/support/whole-height.ts, #848 "No drift") grows the page by the
// scroll bodies that grow with it and by nothing else: a capped body keeps its scroll without a blank band,
// also one that reaches its cap while the page grows, and the page gets its viewport back.

const ORIGIN = 'http://localhost/whole-height';
const VIEWPORT = { width: 375, height: 800 };

const CASES = [
  {
    name: 'capped',
    html: '<main><h1>Kopf</h1><div id="body" style="max-height:256px;overflow-y:auto"><div style="height:1000px"></div></div></main>',
    shot: { viewport: 800, hidden: 1000 - 256 },
  },
  {
    name: 'growing',
    html: '<main id="body" style="height:100vh;overflow-y:auto"><div style="height:2000px"></div></main>',
    shot: { viewport: 2000, hidden: 0 },
  },
  {
    name: 'growing and capped',
    html: '<main id="body" style="height:100vh;overflow-y:auto"><div style="max-height:256px;overflow-y:auto"><div style="height:1000px"></div></div><div style="height:1500px"></div></main>',
    shot: { viewport: 256 + 1500, hidden: 0 },
  },
  {
    name: 'capped while growing',
    html: '<main id="body" style="height:100vh;max-height:900px;overflow-y:auto"><div style="height:2000px"></div></main>',
    shot: { viewport: 900, hidden: 2000 - 900 },
  },
];

async function show(page: Page, html: string): Promise<void> {
  assertWorkspaceTestLock();
  await page.setViewportSize(VIEWPORT);
  await page.route(`${ORIGIN}**`, (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><html lang="de"><head><meta charset="utf-8"><style>body{margin:0}</style></head><body>${html}</body></html>`,
    }),
  );
  await page.goto(ORIGIN);
}

for (const { name, html, shot } of CASES)
  test(`a whole-height capture of a page with a ${name} scroll body`, async ({ page }) => {
    await show(page, html);
    let seen = { viewport: 0, hidden: -1 };
    await atWholeHeight(page, VIEWPORT, async () => {
      seen = await page.evaluate(() => {
        const body = document.getElementById('body');
        return { viewport: innerHeight, hidden: body ? body.scrollHeight - body.clientHeight : -1 };
      });
      return Buffer.from('');
    });
    expect(seen, `${name}: the viewport the shot saw, and what its body still hid`).toEqual(shot);
    expect(page.viewportSize(), 'the page gets its viewport back').toEqual(VIEWPORT);
    const marks = await page.evaluate(() => document.querySelectorAll('[data-capture-scroll-body]').length);
    expect(marks, 'no mark stays behind').toBe(0);
  });
