import { expect, test, type Route } from '@playwright/test';
import { watchInFlight } from '../audit/support/acceptance-in-flight';

const ORIGIN = 'http://in-flight.test';
const PREFETCH = '/arbeitsvorlagen';
const CHUNK = '/_next/static/chunks/live.js';

/** A page that, once `/signal` is answered, changes its address and prefetches a route, as the app router does. */
function routedPage(title: string, address: string): string {
  return `<h1>${title}</h1><script>
    void fetch('/signal').then(() => {
      history.pushState(null, '', '${address}');
      void fetch('${PREFETCH}', { headers: { rsc: '1', 'next-router-prefetch': '1' } }).catch(() => undefined);
    }).catch(() => undefined);
  </script>`;
}

for (const { leaving, address } of [
  { leaving: 'another address', address: '/auftraege' },
  { leaving: 'the address of the next document', address: '/next' },
])
  test(`a request counts until a new document replaces its page, which left for ${leaving}`, async ({
    page,
  }) => {
    const held = new Map<string, Route>();
    await page.route(`${ORIGIN}/**`, (route) => {
      held.set(new URL(route.request().url()).pathname, route);
    });
    const answer = async (path: string, body = ''): Promise<void> => {
      await expect.poll(() => held.has(path)).toBe(true);
      await held.get(path)?.fulfill({ contentType: 'text/html', body });
      held.delete(path);
    };
    const inFlight = watchInFlight(page);
    const start = page.goto(`${ORIGIN}/start`);
    await answer(
      '/start',
      `${routedPage('Start', address)}<script>void fetch('${CHUNK}').catch(() => undefined);</script>`,
    );
    await start;
    await expect.poll(() => held.has(CHUNK)).toBe(true);

    // The old page still changes its address and prefetches while the next document is on its way.
    const next = page.goto(`${ORIGIN}/next`);
    await expect.poll(() => held.has('/next')).toBe(true);
    await answer('/signal');
    await expect.poll(() => held.has(PREFETCH)).toBe(true);
    expect(inFlight.routeLoads(ORIGIN), 'the chunk and the prefetch of the page on screen').toBe(2);
    held.delete(PREFETCH);
    await answer('/next', routedPage('Next', '/kunden'));
    await next;
    await expect(page.getByRole('heading', { name: 'Next' })).toBeVisible();
    expect(inFlight.routeLoads(ORIGIN), 'the requests of the replaced page').toBe(0);

    // The new page's own prefetch counts through a change of its address, until its answer arrives.
    await answer('/signal');
    await expect.poll(() => held.has(PREFETCH)).toBe(true);
    await page.evaluate(() => history.pushState(null, '', '/next'));
    expect(inFlight.routeLoads(ORIGIN), 'the prefetch of the new page').toBe(1);
    await answer(PREFETCH);
    await expect.poll(() => inFlight.routeLoads(ORIGIN)).toBe(0);
    inFlight.stop();
  });
