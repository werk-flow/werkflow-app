import { expect, test } from '@playwright/test';
import { Interception } from '../audit/support/acceptance-interception';
import { stateCapturePlan } from '../audit/support/acceptance-state-plan';
import { startSkeletonGeometry, stopSkeletonGeometry } from '../../lib/testing/skeleton-geometry/recorder';

test('real null and visible fallbacks preserve spacing and retain the barrier through child read registration', async ({
  page,
}) => {
  const { createServer } = await import('node:http');
  const received: string[] = [];
  const server = createServer((request, response) => {
    response.setHeader('content-type', 'text/html');
    if (request.url?.startsWith('/api/')) received.push(request.url);
    response.end(
      request.url?.startsWith('/api/')
        ? 'Bereit'
        : '<!doctype html><html lang="de"><body><div id="root"></div></body></html>',
    );
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  let interception: Interception | undefined;
  let draining: Promise<void> | undefined;
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('The registry fixture has no HTTP port.');
    await page.goto(`http://127.0.0.1:${address.port}`);
    const bundle = process.env.WERKFLOW_UI_CONTRACT_BUNDLE;
    const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
    if (!bundle || !css) throw new Error('Run the registry contract through bun run test:ui.');
    await page.addStyleTag({ path: css });
    await page.evaluate(() => {
      window.uiContractFixture = 'skeleton-mount';
    });
    await page.addScriptTag({ path: bundle });
    await expect(page.getByRole('heading', { name: 'Komponentenverträge', exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean(window.uiMountScene))).toBe(true);
    interception = new Interception(page, stateCapturePlan('loading', 'tab'), '/');
    await interception.install();
    await interception.arm();
    await startSkeletonGeometry(page);
    await page.getByRole('button', { name: 'Bereiche laden', exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.getAttribute('data-mount-fallback-pending')))
      .toBe('2');
    const control = await page.getByRole('region', { name: 'Ohne Beobachtung', exact: true }).boundingBox();
    const observed = await page.getByRole('region', { name: 'Mit Beobachtung', exact: true }).boundingBox();
    expect(observed?.height, 'The actual fallback adds no structural spacing').toBe(control?.height);
    draining = interception.resumeInOrder();
    await page.evaluate(() => window.uiMountScene.server());
    await expect.poll(() => page.evaluate(() => window.uiMountScene.registered)).toEqual(['earlier']);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.getAttribute('data-mount-fallback-pending')))
      .toBe('1');
    expect(received).toEqual([]);
    await page.evaluate(() => window.uiMountScene.code());
    await draining;
    await expect
      .poll(() => page.evaluate(() => window.uiMountScene.registered))
      .toEqual(['earlier', 'later']);
    expect(received).toEqual(['/api/mount-earlier', '/api/mount-later']);
    expect(await page.evaluate(() => window.uiMountScene.laterSawFirstReady)).toBe(true);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.hasAttribute('data-mount-fallback-pending')))
      .toBe(false);
    await stopSkeletonGeometry(page);
  } finally {
    await page.evaluate(() => {
      window.uiMountScene?.server();
      window.uiMountScene?.code();
    });
    await draining;
    await interception?.release();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
