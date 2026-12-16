import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { showAppFonts } from '../audit/support/app-fonts';

const repository = resolve(__dirname, '../..');

/** Each font app/layout.tsx wires: its family, which next/font names after the constant, its variable, its file and how the browser treats a late one. */
const WIRED = [
  ...readFileSync(resolve(repository, 'app/layout.tsx'), 'utf8').matchAll(
    /const \w+ = localFont\(\{[\s\S]*?\}\)/g,
  ),
].map(([call]) => {
  const value = (pattern: RegExp): string => {
    const found = pattern.exec(call)?.[1];
    if (!found) throw new Error(`A font of app/layout.tsx has no ${pattern.source}.`);
    return found;
  };
  return {
    family: value(/const (\w+) =/),
    variable: value(/variable: '([^']+)'/),
    file: value(/src: '\.\.\/fonts\/([^']+)'/),
    weight: value(/weight: '([^']+)'/),
    display: value(/display: '([^']+)'/),
    fallback: value(/fallback: \['([^']+)'/),
  };
});
const FILES = [...new Set(WIRED.map(({ file }) => file))];

/** The page as the app serves it: its fonts preload, its stylesheet blocks, its faces name their stand-ins. */
const HEAD = `<!doctype html><html lang="de"><head><meta charset="utf-8">
  <script>
    window.arrived = new Set();
    window.arrive = (link) => {
      if (window.arrived.add(link.href).size === ${FILES.length}) fetch('/fonts-arrived');
    };
  </script>
  ${FILES.map((file) => `<link rel="preload" href="/${file}" as="font" type="font/woff2" crossorigin onload="arrive(this)">`).join('')}
  <link rel="stylesheet" href="/app.css">
  <style>
    ${WIRED.map(
      ({ family, file, weight, display }) =>
        `@font-face { font-family: '${family}'; font-weight: ${weight}; font-display: ${display}; src: url(/${file}) format('woff2'); }`,
    ).join(' ')}
    :root { ${WIRED.map(({ family, variable, fallback }) => `${variable}: '${family}', '${fallback}', sans-serif;`).join(' ')} }
    /* Phones, Macs and Windows place letters between pixels; this browser does when asked. */
    * { text-rendering: geometricPrecision; }
  </style></head>`;

const BODY = `<body class="font-sans">
  <header style="display: flex; justify-content: space-between; padding: 1rem">
    <h1 class="font-heading text-2xl" style="font-weight: 600">Zeiterfassung</h1>
    <button class="text-action font-semibold" style="padding: 0.5rem 1rem; white-space: nowrap">Zeit nachtragen</button>
  </header>
  <p style="padding: 0 1rem">Gas-Brennwerttherme in der Wohnung im zweiten Obergeschoss tauschen, den Heizkreis spülen und die Übergabe mit Familie Größer vor Ort vorbereiten.</p>
  <p>Der Absatz darunter steht, wo der Umbruch darüber endet.</p>
  <span class="font-figure" style="font-weight: 600" hidden>07:30–16:00</span>
  <script>
    window.positions = [];
    const record = () => {
      const now = JSON.stringify([...document.querySelectorAll('h1, button, p')].map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y, width, height };
      }));
      if (window.positions.at(-1) !== now) window.positions.push(now);
      requestAnimationFrame(record);
    };
    requestAnimationFrame(record);
  </script></body></html>`;

async function twoFrames(page: Page): Promise<void> {
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(undefined)))),
  );
}

/** Every geometry the page had in a frame, in order: one entry means nothing ever moved. The page records in frames, so a read waits for them. */
async function positions(page: Page): Promise<unknown> {
  await twoFrames(page);
  return page.evaluate(() => Reflect.get(window, 'positions'));
}

/** Each text is as wide as in its font's own file, loaded under a name of its own. */
async function expectOwnFonts(page: Page): Promise<void> {
  const widths = await page.evaluate(async (wired) => {
    for (const { family, file, weight } of wired)
      document.fonts.add(await new FontFace(`file of ${family}`, `url(/${file})`, { weight }).load());
    return [...document.querySelectorAll('h1, button, span')].map((element) => {
      if (!(element instanceof HTMLElement)) throw new Error('Every sample is an HTML element.');
      const family = getComputedStyle(element).fontFamily.split(',')[0]?.replace(/["']/g, '').trim() ?? '';
      const copy = document.createElement('span');
      copy.textContent = element.textContent;
      copy.style.cssText = 'position: absolute; white-space: nowrap;';
      element.hidden = false;
      element.append(copy);
      const shown = copy.getBoundingClientRect().width;
      copy.style.fontFamily = `'file of ${family}'`;
      const inItsFont = copy.getBoundingClientRect().width;
      copy.remove();
      return { shown, inItsFont };
    });
  }, WIRED);
  expect(widths).toHaveLength(WIRED.length);
  for (const { shown, inItsFont } of widths) expect(shown, JSON.stringify(widths)).toBe(inItsFont);
}

test('a font that misses the first paint moves nothing, and the next load shows it', async ({ page }) => {
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  const stylesheet = readFileSync(css);
  const { createServer } = await import('node:http');
  const release = Promise.withResolvers<undefined>();
  const cached = Promise.withResolvers<undefined>();
  let visits = 0;
  let fontRequests = 0;
  // A server of its own: a route handler would switch off the browser's cache, which the next load needs.
  const server = createServer((request, response) => {
    const file = FILES.find((name) => request.url === `/${name}`);
    if (file) {
      fontRequests += 1;
      response.writeHead(200, {
        'content-type': 'font/woff2',
        'cache-control': 'public, max-age=31536000, immutable',
      });
      void release.promise.then(() => response.end(readFileSync(resolve(repository, 'fonts', file))));
    } else if (request.url === '/app.css') {
      response.writeHead(200, { 'content-type': 'text/css' });
      response.end(stylesheet);
    } else if (request.url === '/fonts-arrived') {
      if (visits === 2) cached.resolve(undefined);
      response.end();
    } else if (request.url === '/') {
      visits += 1;
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      response.write(HEAD);
      // The second visit paints once its fonts came out of the cache, however busy the machine is.
      if (visits === 1) response.end(BODY);
      else void cached.promise.then(() => response.end(BODY));
    } else response.writeHead(404).end();
  });
  await new Promise<void>((done, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', done);
  });
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('The font server has no port.');
    const url = `http://127.0.0.1:${address.port}/`;
    await page.setViewportSize({ width: 375, height: 812 });

    await test.step('the fonts arrive after the first paint', async () => {
      await page.goto(url, { waitUntil: 'commit' });
      await expect
        .poll(() => page.evaluate(() => performance.getEntriesByName('first-contentful-paint').length))
        .toBe(1);
      await twoFrames(page);
      expect(await page.evaluate(() => Reflect.get(window, 'arrived').size)).toBe(0);
      release.resolve(undefined);
      await expect.poll(() => page.evaluate(() => Reflect.get(window, 'arrived').size)).toBe(FILES.length);
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      expect(await positions(page), 'every geometry the page had').toHaveLength(1);
    });

    await test.step('a capture of that page shows the fonts, not their stand-ins', async () => {
      const heading = page.getByRole('heading');
      const standIn = await heading.boundingBox();
      await showAppFonts(page);
      expect(await heading.boundingBox()).not.toEqual(standIn);
      await expectOwnFonts(page);
    });

    await test.step('the next load shows every font, also in a figure that appears later', async () => {
      const requested = fontRequests;
      await page.reload();
      await expectOwnFonts(page);
      await twoFrames(page);
      expect(await positions(page)).toHaveLength(1);
      expect(fontRequests, 'the cache answered').toBe(requested);
    });
  } finally {
    release.resolve(undefined);
    server.closeAllConnections();
    await new Promise<void>((done, reject) => server.close((error) => (error ? reject(error) : done())));
  }
});
