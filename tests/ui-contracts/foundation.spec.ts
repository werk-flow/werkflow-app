import { join } from 'node:path';
import { showAppFonts } from '../audit/support/app-fonts';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { grundlagenFindings } from '../../lib/testing/drift/grundlagen';
import {
  armPress,
  interactionGeometry,
  releasePress,
  samplePress,
} from '../../lib/testing/interaction-audit/browser';
import { grundlagenReference, placeGrundlagenProbes } from '../audit/support/drift/registry';
import { nextFrames } from '../audit/support/layout-measure';
import { expectPrimaryActions } from '../audit/support/primary-actions';
import { appFonts } from './app-fonts';
import { expectDockedActions } from './dialog-actions';
import { answerHeldWrite, openContractFixture } from './open-fixture';
import { settleTransitions, switchScheme } from '../../lib/testing/scheme';

/** Opens the page with its fonts and every staged layer in place, and collects what the browser reports. */
async function openFoundation(page: Page, width: number, fonts = appFonts()): Promise<string[]> {
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') failures.push(message.text());
  });
  await page.setViewportSize({ width, height: 900 });
  await openContractFixture(page, 'foundation', {
    stylesheet: true,
    // The open alert dialog takes the pointer from the rest of the page; the hover step needs it.
    extraCss: `${fonts} body { pointer-events: auto !important; }`,
    heading: 'Grundlagen',
  });
  await page.evaluate(async () => {
    await Promise.all([...document.fonts].map((face) => face.load().catch(() => undefined)));
    await document.fonts.ready;
  });
  const layers = page.getByRole('region', { name: 'Fenster und Menüs' });
  // The open alert dialog hides the other layers from assistive technology.
  await expect(layers.getByRole('dialog', { includeHidden: true })).toHaveCount(2);
  await expect(layers.getByRole('alertdialog')).toHaveCount(1);
  return failures;
}

/** The ready and the loading example of the group "Listenseite"; other groups show list pages too. */
function exampleLists(page: Page): Locator {
  return page
    .getByRole('region', { name: 'Seitenaufbau' })
    .locator(
      'div:has(> div > p:text-is("Listenseite")) [data-pattern="list-page"]:has([data-pattern-region="filters"])',
    );
}

for (const width of [375, 1280]) {
  test.describe(`the Grundlagen page at ${width} px`, () => {
    // Opening the page is most of the work, so both themes read the one opened page.
    let page: Page;
    let failures: string[];
    test.beforeAll(async ({ browser }) => {
      page = await browser.newPage();
      failures = await openFoundation(page, width);
    });
    test.afterAll(() => page.close());

    test('route links and in-page tabs share the underline and keep their semantics', async () => {
      const area = page
        .getByRole('navigation', { name: 'Beispielbereich' })
        .getByRole('link', { name: 'Übersicht' });
      const selectedTab = (name: string) =>
        page.getByRole('tablist', { name, exact: true }).getByRole('tab', { selected: true });
      const tab = selectedTab('Aufgabenstatus');
      const view = selectedTab('Ansicht');
      await expect(area).toHaveAttribute('href', '/ui-contracts');
      await expect(area).toHaveAttribute('aria-current', 'page');
      await expect(tab.getByText('2', { exact: true })).toHaveCSS('font-weight', '500');
      const measure = (active: Locator) =>
        active.evaluate((item) => {
          const label = getComputedStyle(item);
          const line = getComputedStyle(item, '::after');
          const strip = getComputedStyle(item.parentElement ?? item);
          return {
            size: label.fontSize,
            weight: label.fontWeight,
            padding: label.padding,
            height: label.height,
            gap: strip.columnGap,
            divider: strip.borderBottomWidth,
            underline: line.height,
            offset: line.bottom,
            coversLabel: line.left === '0px' && line.right === '0px' && line.backgroundColor === label.color,
          };
        });
      const expected = {
        size: width === 375 ? '14px' : '13px',
        weight: '700',
        padding: '0px 1px',
        height: '38px',
        gap: '20px',
        divider: '1px',
        underline: '3px',
        offset: '0px',
        coversLabel: true,
      };
      expect(await Promise.all([measure(area), measure(tab), measure(view)])).toEqual([
        expected,
        { ...expected, height: width === 375 ? '44px' : '38px' },
        { ...expected, divider: '0px', gap: '16px', height: width === 375 ? '44px' : '36px' },
      ]);
      const loading = exampleLists(page).locator(
        '[data-pattern="page-tabs"][aria-busy="true"] [data-pattern-region="strip"]',
      );
      await expect(loading).toHaveCSS('height', width === 375 ? '45px' : '39px');
    });

    test('the loading list action keeps the ready button width and padding', async () => {
      const primary = exampleLists(page).locator('[data-pattern-region="primary"]:visible');
      const measure = (control: Locator) =>
        control.evaluate((element) => ({
          width: element.getBoundingClientRect().width,
          padding: getComputedStyle(element).paddingInline,
        }));
      const ready = await measure(primary.locator('button'));
      expect(ready.width).toBeGreaterThan(0);
      expect(await measure(primary.locator('[data-slot="skeleton"] > span'))).toEqual(ready);
    });

    test('filter placeholders fit on the same line as the ready controls', async () => {
      const lists = exampleLists(page);
      const controls =
        width === 375 ? '[data-pattern-region="tools"] > :last-child' : '[data-pattern-region="filters"]';
      const sizes = await lists
        .locator(controls)
        .evaluateAll((rows) =>
          rows.map((row) => Array.from(row.children, (button) => button.getBoundingClientRect().width)),
        );
      expect(sizes).toHaveLength(2);
      expect(sizes[0]).toHaveLength(width === 375 ? 1 : 2);
      expect(sizes[1]).toEqual(sizes[0]);
    });

    test('a table of fields pairs its short fields on the phone and shows an error in the row of its field', async () => {
      const fields = page.getByRole('region', { name: 'Felder' });
      const labels = ['Stundensatz (€)', 'Zuschlag (%)', 'Text auf der Rechnung', 'Kostenstelle'];
      const field = (label: string, name: string) =>
        fields.getByLabel(`${label} für ${name}`, { exact: true }).filter({ visible: true });
      const refusedRow = 'Notdienst an Sonn- und Feiertagen';
      const names = ['Montage', refusedRow, 'Wartung'];
      // All rows are measured at once: the page is long, and every single look at it takes its time.
      const measured = await fields
        .getByLabel(new RegExp(` für (${names.join('|')})$`))
        .filter({ visible: true })
        .evaluateAll((nodes) =>
          nodes.map((node) => {
            const { left, right, top, height } = node.getBoundingClientRect();
            return { label: node.getAttribute('aria-label'), left, right, top, height };
          }),
        );
      expect(measured.map(({ label }) => label)).toEqual(
        names.flatMap((name) => labels.map((label) => `${label} für ${name}`)),
      );
      for (const [index, name] of names.entries()) {
        const boxes = measured.slice(index * labels.length, (index + 1) * labels.length);
        const [rate, surcharge, text, costCentre] = boxes;
        if (!rate || !surcharge || !text || !costCentre) throw new Error('A row has four fields.');
        const heights = boxes.map(({ height }) => height);
        if (width === 1280) {
          expect(heights).toEqual([36, 36, 36, 36]);
          expect(new Set(boxes.map(({ top }) => top)).size, name).toBe(1);
          continue;
        }
        expect(heights).toEqual([44, 44, 44, 44]);
        expect(surcharge.left - rate.right, name).toBe(12);
        expect(surcharge.top, name).toBe(rate.top);
        expect(surcharge.right - surcharge.left, name).toBe(rate.right - rate.left);
        // A long field, and a short one without a short neighbour, take the whole card.
        for (const single of [text, costCentre])
          expect([single.left, single.right], name).toEqual([rate.left, surcharge.right]);
      }
      // Tab goes through a row in the order the eye reads it.
      await field('Stundensatz (€)', refusedRow).focus();
      for (const label of labels.slice(1)) {
        await page.keyboard.press('Tab');
        await expect(field(label, refusedRow)).toBeFocused();
      }
      if (width === 375) {
        const card = fields.locator('[data-slot="list-row"]:visible').filter({ hasText: refusedRow });
        for (const label of labels) {
          await card.getByText(label, { exact: true }).click();
          await expect(field(label, refusedRow)).toBeFocused();
        }
      }
      for (const [label, message] of [
        ['Stundensatz (€)', 'Gib den Stundensatz an.'],
        ['Kostenstelle', 'Gib eine Kostenstelle mit genau vier Ziffern an.'],
      ] as const) {
        await expect(field(label, refusedRow)).toHaveAttribute('aria-invalid', 'true');
        await expect(field(label, refusedRow)).toHaveAccessibleDescription(message);
      }
      // A problem that a field finds itself when it is left keeps the row's fields on one line too.
      const rate = field('Stundensatz (€)', 'Montage');
      const top = (control: Locator) => control.evaluate((node) => node.getBoundingClientRect().top);
      await rate.fill('abc');
      await rate.press('Tab');
      await expect(rate).toHaveAttribute('aria-invalid', 'true');
      expect(await top(rate)).toBe(await top(field('Zuschlag (%)', 'Montage')));
      await rate.fill('62,00');
      await rate.press('Tab');
      await expect(rate).not.toHaveAttribute('aria-invalid');
      if (width === 1280) {
        const table = await fields.locator('tbody:has([role="alert"])').evaluate((body) => {
          const alerts = [...body.querySelectorAll<HTMLElement>('[role="alert"]')];
          const rows = () =>
            [...body.querySelectorAll('tr')].map((row) => ({
              height: row.getBoundingClientRect().height,
              columns: [...row.cells].map((cell) => cell.getBoundingClientRect().width),
            }));
          const placed = alerts.map((alert) => {
            const box = alert.getBoundingClientRect();
            const input = alert.closest('td')?.querySelector('input')?.getBoundingClientRect();
            const row = alert.closest('tr')?.getBoundingClientRect();
            return {
              sign: alert.querySelector('svg') !== null,
              underItsField: input !== undefined && box.left === input.left && box.top > input.bottom,
              inItsColumn:
                input !== undefined && box.right <= input.right && alert.scrollWidth <= alert.clientWidth,
              aboveTheLine: row !== undefined && box.bottom < row.bottom,
            };
          });
          const shown = rows();
          for (const alert of alerts) alert.style.display = 'none';
          const without = rows();
          for (const alert of alerts) alert.style.display = '';
          return { placed, shown, without };
        });
        const inPlace = { sign: true, underItsField: true, inItsColumn: true, aboveTheLine: true };
        expect(table.placed).toEqual([inPlace, inPlace]);
        const [before, refused, after] = table.shown;
        // One row per entry: the messages open no row of their own.
        expect(table.shown).toHaveLength(3);
        // The messages, however long, move no column and no other row.
        expect([before, after]).toEqual([table.without[0], table.without[2]]);
        expect(refused?.columns).toEqual(before?.columns);
        // The field, the cell's padding and its halves of the lines around: what a row without an error always took.
        expect([before?.height, after?.height]).toEqual([53, 52.5]);
        return;
      }
      // No label is too long for its half: the words themselves are measured, because they spill without
      // widening their field.
      const spilled = await fields
        .locator('[data-slot="list-row"]:visible [data-slot="field"]')
        .evaluateAll((parts) => {
          const labels = parts.map((part) => part.querySelector('label > span'));
          const before = labels.map((label) => label?.textContent ?? '');
          for (const label of labels) if (label) label.textContent = 'Überstundenzuschlagssatzgrundlage';
          const spills = parts.map((part) => {
            const words = document.createRange();
            words.selectNodeContents(part);
            const edge = part.getBoundingClientRect().right;
            return [...words.getClientRects()].some(({ right }) => right > edge + 0.5);
          });
          for (const [index, label] of labels.entries()) if (label) label.textContent = before[index] ?? '';
          return before.filter((_, index) => spills[index]);
        });
      expect(spilled).toEqual([]);
    });

    if (width === 375) {
      test('a phone row reserves its action and the full height of its team and progress while loading', async () => {
        const lists = page
          .getByRole('region', { name: 'Seitenaufbau' })
          .locator('[data-pattern="list-page"]');
        const sizes = (state: string) =>
          lists
            .locator(`[data-slot="list-row"]${state}:has([data-slot="progress"])`)
            .evaluateAll((rows) => rows.map((row) => [row.clientWidth, row.clientHeight]));
        const ready = await sizes(':not([data-skeleton])');
        expect(ready).toHaveLength(2);
        expect(await sizes('[data-skeleton]')).toEqual(ready);
      });
    }

    for (const scheme of ['light', 'dark'] as const) {
      test(`renders in the ${scheme} theme`, async ({}, testInfo) => {
        // The other theme's picture leaves the window as high as the page, and `vh` parts grow with it.
        await page.setViewportSize({ width, height: 900 });
        await switchScheme(page, scheme);
        const size = await page.evaluate(() => ({
          width: document.documentElement.scrollWidth,
          height: document.documentElement.scrollHeight,
        }));
        expect(size.width).toBe(width);
        if (width === 375) {
          // The app shell gives the hint the whole phone width. The hint adds its own gutters.
          const hint = page.getByRole('complementary', {
            name: 'WerkFlow installieren',
            includeHidden: true,
          });
          const gutters = await hint.evaluate((el) => {
            const { left, right } = el.getBoundingClientRect();
            return [left, innerWidth - right];
          });
          expect(gutters).toEqual([16, 16]);
        }
        // A stage cuts off what is taller than itself.
        const cutOff = await page
          .getByTestId('stage')
          .evaluateAll((stages) =>
            stages.flatMap((stage) =>
              stage.scrollHeight > stage.clientHeight
                ? [`${stage.textContent?.slice(0, 40)}: ${stage.scrollHeight} px in ${stage.clientHeight} px`]
                : [],
            ),
          );
        expect(cutOff).toEqual([]);
        // Everything in the first screen: an open menu stands at its button, wherever that is.
        await page.setViewportSize(size);
        const path = join(
          process.env.WERKFLOW_UI_CONTRACT_RUN_DIRECTORY ?? testInfo.outputDir,
          'grundlagen',
          `grundlagen-${width}-${scheme}.png`,
        );
        await page.screenshot({ path, animations: 'disabled' });
        console.log(path);
        expect(failures).toEqual([]);
      });
    }
  });
}

test('the Grundlagen page follows the stylesheet and paints a state as the pointer would', async ({
  page,
}) => {
  const failures = await openFoundation(page, 1280);

  await test.step('a new token appears by itself', async () => {
    await page.addStyleTag({ content: ':root { --unknown-role: #123456; }' });
    // The page reads its colours again when the theme changes.
    await switchScheme(page, 'dark');
    await expect(page.getByRole('region', { name: 'Farben' })).toContainText(
      '--unknown-roleNoch ohne Erklärung.#123456',
    );
  });

  await test.step('a shown state looks like the real one', async () => {
    const paint = (label: string): Promise<string> =>
      page
        .getByRole('row', { name: new RegExp(`^${label}`) })
        .evaluate((row) => getComputedStyle(row).backgroundColor);
    // The step before changed the theme: a colour still on its way to the dark one is no state's.
    await nextFrames(page, { finishColorTransitions: true });
    const [normal, shown] = [await paint('Normal'), await paint('Zeiger darüber')];
    expect(shown).not.toBe(normal);
    await page.getByRole('row', { name: /^Normal/ }).hover();
    await expect.poll(() => paint('Normal')).toBe(shown);
  });
  await test.step('row and month icons show the muted fill on hover', async () => {
    const muted = await page.evaluate(() => {
      const sample = document.body.appendChild(document.createElement('div'));
      sample.style.backgroundColor = 'var(--muted)';
      const fill = getComputedStyle(sample).backgroundColor;
      sample.remove();
      return fill;
    });
    // The row menu is an icon button; the month arrows are squares of the date picker's day grid.
    for (const [button, side] of [
      [page.getByRole('region', { name: 'Buttons' }).getByLabel('Aktionen öffnen'), '36px'],
      [page.getByRole('button', { name: 'Zum vorherigen Monat' }), '32px'],
      [page.getByRole('button', { name: 'Zum nächsten Monat' }), '32px'],
    ] as const) {
      await expect(button).toHaveCSS('width', side);
      await expect(button).toHaveCSS('height', side);
      await button.hover();
      await expect(button).toHaveCSS('background-color', muted);
    }
  });
  expect(failures).toEqual([]);
});

/** Controls as the app draws them: one word carries its own difference, which a sentence evens out. */
const LABELS = ['Abbrechen', 'Speichern', 'Löschen', 'Kalendereintrag', 'Ausführung starten'];

test('each stand-in is as wide and as high as its font', async ({ page }) => {
  const stylesheet = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!stylesheet) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  const measure = async (arrived: boolean): Promise<{ width: number; height: number }[]> => {
    await page.setContent(`
      <p style="font: 400 100px/normal var(--font-text)">Murat ist am Montag frei und hat die Qualifikation für Wärmepumpen. Auftrag 2026-0412, Familie Größer.</p>
      <p style="font: 500 100px/normal var(--font-text)">Mitarbeiter, Zeiterfassung, Qualifikationen, Leistung übernehmen, Nicht begonnen</p>
      <p style="font: 600 100px/normal var(--font-title)">Gas-Brennwerttherme tauschen, Kontakt vor Ort, Dokumente und Bilder, Übergabe an das Büro</p>
      <p style="font: 600 100px/normal var(--font-number); font-feature-settings: 'ss20'">07:30–16:00 142 Std. 30 Min. 1.234,50 03:24</p>
      ${LABELS.map((label) => `<p class="text-action font-semibold">${label}</p>`).join('')}`);
    await page.addStyleTag({ path: stylesheet });
    await page.addStyleTag({
      // Phones, Macs and Windows place letters between pixels. This browser rounds each letter to a
      // whole pixel unless asked, which adds up to several pixels a word in both fonts.
      content: `${appFonts(arrived)} p { position: absolute; white-space: nowrap; text-rendering: geometricPrecision; }`,
    });
    return page.evaluate(async () => {
      document.body.getBoundingClientRect();
      await document.fonts.ready;
      return [...document.querySelectorAll('p')].map((line) => {
        const { width, height } = line.getBoundingClientRect();
        return { width, height };
      });
    });
  };
  const standIns = await measure(false);
  const arrived = await measure(true);
  const changes = arrived.map((line, index) => ({
    width: Math.abs(line.width - (standIns[index]?.width ?? 0)),
    height: Math.abs(line.height - (standIns[index]?.height ?? 0)),
    of: line,
  }));
  const report = JSON.stringify(changes);
  const lines = changes.slice(0, -LABELS.length);
  expect(lines, report).toHaveLength(4);
  for (const { width, height, of } of lines) {
    expect(width / of.width, report).toBeLessThan(0.02);
    expect(height / of.height, report).toBeLessThan(0.02);
  }
  for (const { width, height } of changes.slice(-LABELS.length)) {
    expect(width, report).toBeLessThan(1.5);
    expect(height, report).toBe(0);
  }
});

test('the chat specimen keeps one filled action beside its two proposals', async ({ page }, testInfo) => {
  await openContractFixture(page, 'chat-page', {
    stylesheet: true,
    heading: 'Heizkörper im Besprechungsraum',
  });
  await expectPrimaryActions(page, 'foundation:chat-page', testInfo);
});

for (const width of [375, 1280])
  test(`a loading section at ${width} px holds the place of its heading and content`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'section', {
      stylesheet: true,
      extraCss: appFonts(),
      heading: 'Abschnitte',
    });
    // One call measures every pair of the fixture: a loading section, then the same one ready.
    const pairs = await page.evaluate(async () => {
      await document.fonts.ready;
      const measure = (section: Element | undefined) => {
        const title = section?.querySelector('h2');
        const content = section?.querySelector('[data-pattern-region="content"]');
        if (!section || !title || !content) throw new Error('A section has no title or no content.');
        const from = section.getBoundingClientRect();
        const place = (element: Element) => {
          const { left, top, width, height } = element.getBoundingClientRect();
          return { left: left - from.left, top: top - from.top, width, height };
        };
        const words = title.firstElementChild ?? title;
        const row = section.querySelector('[data-pattern-region="heading"] > div > div');
        return {
          place: { title: place(title), content: place(content) },
          shown: getComputedStyle(words).visibility === 'visible',
          // The title and the count keep the room they need beside the action.
          fits: row !== null && row.scrollWidth <= row.clientWidth && title.clientWidth > 0,
        };
      };
      return [...document.querySelectorAll('[data-testid^="section-"]')].map((pair) => ({
        name: `${pair.getAttribute('data-testid')}: ${pair.querySelector('h2')?.textContent}`,
        loading: measure(pair.children[0]),
        ready: measure(pair.children[1]),
      }));
    });
    // Three densities, each with a button, with a note, with a title that wraps on the phone, and crowded.
    expect(pairs).toHaveLength(12);
    for (const { name, loading, ready } of pairs) {
      expect(loading.place, name).toEqual(ready.place);
      expect([loading.shown, ready.shown], name).toEqual([false, true]);
      expect([loading.fits, ready.fits], name).toEqual([true, true]);
    }
  });

for (const width of [375, 1280, 1920]) {
  test(`chat at ${width} px keeps the composer below the timeline and history in reach`, async ({ page }) => {
    await page.setViewportSize({ width, height: 480 });
    const title = 'Heizkörper im Besprechungsraum';
    await openContractFixture(page, 'chat-page', { stylesheet: true, heading: title });
    const chat = page.getByRole('main').locator('[data-pattern="chat-page"]');
    const composer = chat.locator('[data-pattern-region="composer"]');
    const history = chat.locator('[data-pattern-region="chats"]:visible');
    const input = chat.getByRole('textbox', { name: 'Nachricht' });
    const target = width === 375 ? '44px' : '36px';
    const send = composer.getByRole('button', { name: 'Senden' });
    // The desktop's paperclip; the phone's one attach button, which offers a file or a photo.
    const attach = composer.getByRole('button', {
      name: width === 375 ? 'Anhängen' : 'Datei anhängen',
      exact: true,
    });
    for (const action of [send, attach]) {
      await expect(action).toHaveCSS('height', target);
      await expect(action).toHaveCSS('width', target);
    }
    const radius = (node: Element) => parseFloat(getComputedStyle(node).borderTopLeftRadius);
    const sendRadius = await send.evaluate(radius);
    if (width === 375) expect(sendRadius).toBeGreaterThanOrEqual(22);
    else expect(sendRadius).toBe(await attach.evaluate(radius));
    await expect(chat.getByRole('button', { name: 'Heute', exact: true })).toHaveCSS('height', target);
    const body = chat.locator('[data-page-body]');
    const bottom = () => composer.evaluate((element) => element.getBoundingClientRect().bottom);
    await expect.poll(bottom).toBe(480);
    await expect.poll(() => chat.evaluate((root) => root.scrollWidth)).toBe(width);
    if (width === 375) await expect(history).toHaveCount(0);
    else {
      const left = await composer.evaluate((element) => element.getBoundingClientRect().left);
      await expect
        .poll(() => history.evaluate((element) => element.getBoundingClientRect().right))
        .toBe(left);
      const messages = chat.getByRole('list', { name: 'Verlauf' });
      const firstPixel = await messages.evaluate((element) => element.getBoundingClientRect().left);
      await expect
        .poll(() => composer.locator('form').evaluate((element) => element.getBoundingClientRect().left))
        .toBe(firstPixel);
    }
    await input.fill('Später');
    await chat.getByRole('button', { name: width === 375 ? 'Alle Chats' : 'Neuer Chat' }).click();
    await expect(history).toHaveCount(1);
    const task = chat.getByRole('button', { name: 'Fasse diesen Auftrag zusammen.' });
    await expect(task).toHaveCSS('padding-top', '14px');
    await expect(task).toHaveCSS('padding-left', width === 375 ? '14px' : '16px');
    await expect(task).toHaveCSS('border-top-width', '0px');
    const greeting = chat.getByRole('heading', { name: 'Guten Morgen, Tobias.' });
    await expect(greeting).toBeVisible();
    await expect(greeting).toHaveCSS('font-size', width === 375 ? '24px' : '40px');
    await expect(greeting).toHaveCSS('line-height', width === 375 ? '26.4px' : '44px');
    await history.getByRole('link', { name: title, exact: true }).click();
    await expect(input).toHaveValue('Später');
    await input.press('Enter');
    await expect(input).toHaveValue('');
    await expect(chat.getByRole('status')).toHaveText('Prüft den Termin …');
    await body.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect.poll(bottom).toBe(480);
    await input.fill('Neue Frage');
    const stop = composer.getByRole('button', { name: 'Stopp', exact: true });
    await expect(stop).toBeEnabled();
    await expect(composer.getByRole('button', { name: 'Senden' })).toHaveCount(0);
    await expect(
      chat.getByRole('list', { name: 'Verlauf' }).getByRole('button', { name: 'Stopp' }),
    ).toHaveCount(0);
    await stop.click();
    await expect(input).toHaveValue('Neue Frage');
    await expect(chat.getByRole('button', { name: 'Senden' })).toBeEnabled();
  });
}

for (const width of [375, 1280, 1920]) {
  test(`the form at ${width} px keeps edits through a failed submit and sends them on retry`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'form-page', { stylesheet: true, heading: 'Rückruf vorbereiten' });
    const main = page.getByRole('main');
    const root = main.locator(':scope > [data-pattern="form"]');
    await expect(root).toHaveCount(1);
    await expect(root.getByRole('link', { name: 'Anfragen' })).toHaveAttribute('href', '/anfragen');
    await expect(root.getByRole('link', { name: 'Anfragen' }).locator('svg')).toHaveCSS(
      'width',
      width === 375 ? '22px' : '16px',
    );
    await expect(root.getByRole('heading', { level: 2 })).toHaveText(['Kontakt', 'Gespräch']);
    const headings = root.getByRole('heading', { level: 2 });
    const dimensions = await headings.evaluateAll((nodes) =>
      nodes.map((node) => {
        const section = node.closest('section');
        const content = section?.querySelector('[data-pattern-region="content"]');
        if (!section || !content) throw new Error('A form heading has no section content.');
        const gap = content.getBoundingClientRect().top - node.getBoundingClientRect().bottom;
        return [getComputedStyle(node).fontSize, `${gap}px`, getComputedStyle(section).marginTop];
      }),
    );
    expect(dimensions).toEqual([
      ['16px', '14px', '0px'],
      ['16px', '14px', '30px'],
    ]);
    const rowGap = width === 375 ? '16px' : '18px';
    const rows = root.locator('[data-pattern-region="content"] > div');
    expect(await rows.evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).rowGap))).toEqual([
      rowGap,
      rowGap,
    ]);
    const description = root
      .locator('[data-pattern-region="header"]')
      .getByText('Ergänze die Angaben für das Telefonat.');
    if (width === 375) await expect(description).toBeHidden();
    else await expect(description).toBeVisible();
    const source = root.getByRole('combobox', { name: 'Eingang über' });
    await expect(source).toHaveCSS('height', width === 375 ? '44px' : '36px');
    const first = root.getByRole('textbox', { name: 'Name' });
    const second = root.getByRole('textbox', { name: 'Betrieb' });
    const note = root.getByRole('textbox', { name: 'Notiz' });
    const actions = root.locator('[data-pattern-region="actions"]');
    const save = actions.getByRole('button', { name: 'Speichern' });
    const cancel = actions.getByRole('link', { name: 'Abbrechen' });
    const rect = async (control: Locator) =>
      control.evaluate((node) => {
        const { left, top, bottom, right, width } = node.getBoundingClientRect();
        return { left, top, bottom, right, width };
      });
    const a = await rect(first);
    const b = await rect(second);
    if (width === 375) {
      const back = await rect(root.getByRole('link', { name: 'Anfragen' }));
      const title = await rect(root.getByRole('heading', { level: 1 }));
      expect(back.right).toBeLessThanOrEqual(title.left);
      expect(title.top).toBeLessThan(back.bottom);
      expect(a.left).toBe(b.left);
      expect(b.top).toBeGreaterThan(a.bottom);
      expect((await rect(save)).width).toBe((await rect(actions)).width);
      await expect(cancel).toBeHidden();
    } else {
      expect(a.top).toBe(b.top);
      expect(b.left).toBeGreaterThan(a.right);
      expect((await rect(cancel)).right).toBeLessThan((await rect(save)).left);
      expect((await rect(save)).right).toBe((await rect(actions)).right);
    }
    await note.fill('Rückruf morgen');
    await first.press('Enter');
    await expect(save).toBeDisabled();
    await expect(source).toBeDisabled();
    await expect(source).toHaveClass(/\bbg-muted\b/);
    await note.fill('Rückruf morgen vormittags');
    await answerHeldWrite(page, 'lost');
    await expect(root.locator('[data-pattern-region="feedback"]').getByRole('alert')).toBeVisible();
    await expect(note).toHaveValue('Rückruf morgen vormittags');
    await save.click();
    await expect(save).toBeDisabled();
    expect(await page.evaluate(() => window.uiContractWrites.calls.map(({ input }) => input))).toEqual([
      'Rückruf morgen',
      'Rückruf morgen vormittags',
    ]);
    await answerHeldWrite(page, null);
    await expect(save).toBeEnabled();
    await expect(root.locator('[data-pattern-region="feedback"]')).toHaveCount(0);
  });
}

for (const width of [375, 1280]) {
  test(`the sign-in form at ${width} px keeps reveal and recovery between the password and submit`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'entry-form', { stylesheet: true, heading: 'Willkommen zurück' });
    const main = page.getByRole('main');
    const form = main.locator('form');
    await expect(form).toHaveAttribute('method', 'post');
    await expect(form).toHaveCSS('width', width === 375 ? '343px' : '448px');
    expect(
      await form
        .locator(':scope > [data-pattern-region]')
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-pattern-region'))),
    ).toEqual(['fields', 'actions']);
    await expectPrimaryActions(page, 'foundation:entry-form', testInfo);

    const email = form.getByLabel('E-Mail');
    const password = form.getByLabel(/^Passwort \*$/);
    const reveal = form.getByRole('button', { name: 'Passwort anzeigen' });
    const recovery = form.getByRole('link', { name: 'Passwort vergessen?' });
    const submit = form.getByRole('button', { name: 'Anmelden' });
    const control = width === 375 ? '44px' : '36px';
    await expect(reveal).toHaveCSS('width', control);
    await expect(reveal).toHaveCSS('height', control);
    await expect(recovery).toHaveAttribute('href', '/forgot-password');
    await expect(recovery).toHaveCSS('height', control);
    await expect(submit).toHaveCSS('height', width === 375 ? '52px' : '36px');
    await expect(submit).toHaveCSS('width', width === 375 ? '343px' : '448px');
    const gap = await submit.evaluate((button) => {
      const fields = button.closest('form')?.querySelector('[data-pattern-region="fields"]');
      if (!fields) throw new Error('Missing sign-in fields');
      return button.getBoundingClientRect().top - fields.getBoundingClientRect().bottom;
    });
    expect(gap).toBe(24);
    await email.focus();
    await page.keyboard.press('Tab');
    await expect(password).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(reveal).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(password).toHaveAttribute('type', 'text');
    await page.keyboard.press('Space');
    await expect(password).toHaveAttribute('type', 'password');
    await page.keyboard.press('Tab');
    await expect(recovery).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(submit).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(email).toBeFocused();
    await expect(form.getByRole('alert')).toHaveCount(2);
  });

  test(`the form at ${width} px shows a notice without actions and keeps Back usable on a failed refresh`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'form-read', { stylesheet: true, heading: 'Rückruf vorbereiten' });
    const root = page.getByRole('main').locator(':scope > [data-pattern="form"]');
    const fields = root.locator('[data-pattern-region="fields"]');
    const actions = root.locator('[data-pattern-region="actions"]');
    const back = root.getByRole('link', { name: 'Anfragen' });
    const advance = page.getByRole('button', { name: 'Lesestatus ändern' });
    const formBox = (target: Locator) =>
      target.evaluate((node) => {
        const form = node.closest('[data-pattern="form"]')?.getBoundingClientRect();
        if (!form) throw new Error('Expected a form');
        const { x, y, width, height } = node.getBoundingClientRect();
        return { x: x - form.x, y: y - form.y, width, height };
      });
    const line = fields.locator('[data-slot="skeleton"]');
    await expect(line).toBeVisible();
    await expect(actions).toHaveCount(0);
    const loadingLine = await formBox(line);
    await advance.click();
    await expect(fields).toHaveText('Für diese Anfrage ist kein Rückruf vorgesehen.');
    await expect(line).toHaveCount(0);
    await expect(actions).toHaveCount(0);
    await expect(back).toBeVisible();
    expect(await formBox(fields.locator('p'))).toEqual(loadingLine);

    await advance.click();
    const skeleton = actions.locator('[data-slot="skeleton"]');
    await expect(skeleton).toHaveCount(1);
    const loadingSubmit = await formBox(skeleton);
    await advance.click();
    const save = actions.getByRole('button', { name: 'Speichern' });
    await expect(save).toHaveCSS('height', width === 375 ? '52px' : '36px');
    expect(await formBox(save)).toEqual(loadingSubmit);
    await expect(actions.getByText('Abbrechen')).toHaveCount(0);
    const name = fields.getByRole('textbox', { name: 'Name' });
    await name.fill('Muster');
    await advance.click();
    const retry = root.getByRole('button', { name: 'Erneut versuchen' });
    await expect(retry).toBeVisible();
    await placeGrundlagenProbes(page);
    expect(await grundlagenFindings(page, grundlagenReference().glyphs, 'main')).toEqual([]);
    await expect(root.locator('[inert] input')).toHaveValue('Muster');
    await expect(root.locator('[inert] button[type="submit"]')).toHaveCount(1);
    await root.locator('[inert] form').dispatchEvent('submit');
    expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
    await page.keyboard.press('Tab');
    await expect(back).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(retry).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(name).toHaveValue('Muster');
    await expect(save).toBeEnabled();
  });
}

for (const width of [375, 1280]) {
  test(`at ${width} px the selection stays in results and its dialog keeps one action row`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'selection', {
      stylesheet: true,
      extraCss: appFonts(),
      heading: 'Aufträge auswählen',
    });
    const create = page.getByRole('button', { name: 'Auftrag anlegen' });
    const phoneSlot = page
      .getByRole('main')
      .locator('[data-pattern="list-page"] > [data-pattern-region="primary"]');
    const results = page
      .getByRole('main')
      .locator('[data-pattern="list-page"] [data-pattern-region="results"]');
    const bar = results.getByRole('toolbar', { name: 'Ausgewählte Aufträge' });
    await expect(bar).toHaveAttribute('data-pattern', 'bulk-bar');
    const count = bar.locator('[data-pattern-region="count"]');
    await expect(count).toHaveText('3 ausgewählt');
    await expect(count).toHaveCSS('font-size', width === 375 ? '14px' : '13px');
    await expect(count).toHaveCSS('font-weight', '600');
    const gap = await count.evaluate((el) => {
      const divider = el.nextElementSibling;
      if (!divider) throw new Error('The count needs its divider.');
      return divider.getBoundingClientRect().left - el.getBoundingClientRect().right;
    });
    expect(gap).toBe(10);
    await expect(count).toHaveCSS('height', width === 375 ? '21px' : '19.5px');
    await expect(bar).toHaveCSS('padding', '6px 6px 6px 14px');
    await expect(bar).toHaveCSS('height', width === 375 ? '56px' : '48px');
    const first = bar.getByRole('button', { name: 'Einplanen' });
    const clear = bar.getByRole('button', { name: 'Auswahl aufheben' });
    const more = bar.getByRole('button', { name: 'Weitere Aktionen' });
    await expect(bar).toBeInViewport({ ratio: 1 });
    await expect(bar).toHaveCSS('animation-duration', '0.18s');
    for (const colorScheme of ['light', 'dark'] as const) {
      await switchScheme(page, colorScheme);
      const tokens = await page.evaluate(() => {
        const sample = document.body.appendChild(document.createElement('div'));
        sample.style.backgroundColor = 'var(--sidebar)';
        sample.style.borderColor = 'var(--border)';
        sample.style.color = 'var(--sidebar-accent)';
        const { backgroundColor, borderTopColor, color } = getComputedStyle(sample);
        sample.remove();
        return { backgroundColor, borderTopColor, hover: color };
      });
      await expect(bar).toHaveCSS('background-color', tokens.backgroundColor);
      await expect(bar).toHaveCSS('outline-color', tokens.borderTopColor);
      await expect(bar).toHaveCSS('outline-width', '1px');
      await expect(bar).toHaveCSS('outline-style', 'solid');
      await first.hover();
      await expect(first).toHaveCSS('background-color', tokens.hover);
      await expect(first).toHaveCSS('text-decoration-line', 'underline');
    }
    await placeGrundlagenProbes(page);
    expect(await grundlagenFindings(page, grundlagenReference().glyphs, 'main')).toEqual([]);
    const bounds = await bar.evaluate((el) => {
      const { left, right, bottom } = el.getBoundingClientRect();
      return { left, right, bottom: innerHeight - bottom };
    });
    if (width === 375) {
      await expect(phoneSlot).toHaveCount(0);
      await expect(create).toHaveCount(0);
      expect(bounds).toEqual({ left: 16, right: 359, bottom: 12 });
      await expect(first).toHaveCSS('height', '44px');
      await expect(first).toHaveCSS('flex-direction', 'row');
      await expect(first.locator('span')).toBeVisible();
      await expect(bar.getByRole('button')).toHaveCount(3);
      await more.click();
      await page.getByRole('menuitem', { name: 'Exportieren' }).click();
    } else {
      await expect(create).toBeVisible();
      expect(bounds.bottom).toBe(24);
      // Flex centering can put one edge on a fractional layout unit. Compare the painted margins.
      expect(Math.round(bounds.left)).toBe(Math.round(width - bounds.right));
      expect(
        await bar.evaluate(
          (node) => node.parentElement && getComputedStyle(node.parentElement).justifyContent,
        ),
      ).toBe('center');
      await expect(first.locator('span')).toBeVisible();
      await expect(more).toHaveCount(0);
      await bar.getByRole('button', { name: 'Exportieren' }).click();
    }
    const dialog = page.getByRole('dialog', { name: 'Exportieren' });
    await expect(dialog).toHaveAttribute('data-pattern', 'dialog');
    await expect(dialog.locator('[data-pattern-region="header"]')).toHaveCSS('text-align', 'left');
    const body = dialog.locator('[data-pattern-region="body"]');
    await expect(body).toContainText('Pumpe tauschen');
    const footer = dialog.locator('[data-pattern-region="actions"]');
    await expect(footer).toHaveCount(1);
    await expect(footer.getByRole('button')).toHaveCount(2);
    await expectDockedActions(footer);
    if (width === 375)
      await expect(footer.getByRole('button', { name: 'Übernehmen' })).toHaveCSS('height', '44px');
    await footer.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(dialog).toBeHidden();
    await first.focus();
    await first.press('End');
    await expect(clear).toBeFocused();
    const row = results.getByRole('checkbox', { name: 'Heizkreis prüfen' });
    const top = await row.evaluate((el) => el.getBoundingClientRect().top);
    await clear.press('Enter');
    await expect(bar).toHaveCount(0);
    await expect(create).toBeVisible();
    if (width === 375) {
      await expect(create).toBeFocused();
      const position = await create.boundingBox();
      expect(position).toEqual({ x: 16, y: 756, width: 343, height: 44 });
      // A selection arriving while the disappearing action has focus needs a keyboard target.
      await row.evaluate((node) => {
        if (node instanceof HTMLElement) node.click();
      });
      await expect(clear).toBeFocused();
      await clear.press('Enter');
      await expect(create).toBeFocused();
      expect(await create.boundingBox()).toEqual(position);
    }
    expect(await row.evaluate((el) => el.getBoundingClientRect().top)).toBe(top);
    // The loop above ended on dark; the same scheme now runs with reduced motion.
    await switchScheme(page, 'dark', { reducedMotion: 'reduce' });
    await row.click();
    await expect(bar).toHaveCSS('animation-duration', '0.12s');
    await expect(bar.locator('[data-pattern-region="count"]')).toHaveText('1 ausgewählt');
  });
}

// Two 50-row document pages (files and folders) and the longest registered label.
// The 16 px gutters leave the bar 447 and 448 px respectively.
test('the longest selection action stacks only when it needs to and keeps the last row clear', async ({
  page,
}) => {
  await page.setViewportSize({ width: 479, height: 667 });
  await openContractFixture(page, 'selection-limit', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Aufträge auswählen',
  });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const bar = page.getByRole('toolbar', { name: 'Ausgewählte Aufträge' });
  const first = bar.getByRole('button', { name: 'Wiederherstellen' });
  const count = bar.getByText('100 ausgewählt');
  const more = bar.getByRole('button', { name: 'Weitere Aktionen' });
  await expect(first).toHaveCSS('flex-direction', 'row');
  await expect(count).toHaveCSS('height', '21px');
  await page.setViewportSize({ width: 480, height: 667 });
  await expect(first).toHaveCSS('flex-direction', 'row');
  await expect(count).toHaveCSS('height', '21px');
  await expect(more).toBeInViewport({ ratio: 1 });
  await expect(bar).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 375, height: 667 });
  await expect(first).toBeVisible();
  await expect(first).toHaveCSS('flex-direction', 'column');
  await expect(count).toHaveCSS('height', '21px');
  await expect(first).toBeInViewport({ ratio: 1 });
  await expect(more).toBeInViewport({ ratio: 1 });
  const last = page.getByRole('checkbox', { name: 'Auftrag 100', exact: true });
  await last.evaluate((node) => {
    const scroller = node.closest('[data-page-body]');
    if (!scroller) throw new Error('Expected the list scroll area');
    scroller.scrollTop = scroller.scrollHeight;
  });
  const row = await last.evaluate((node) => node.closest('label')?.getBoundingClientRect().bottom);
  expect(row).toBeLessThanOrEqual(await bar.evaluate((node) => node.getBoundingClientRect().top));
});

for (const variant of ['outline', 'ghost']) {
  test(`hover underlines the ${variant} label without changing the fill`, async ({ page }) => {
    await openContractFixture(page, 'interaction-registry', { stylesheet: true, heading: 'Aufgaben' });
    const button = page.getByRole('button', { name: variant, exact: true });
    const fill = await button.evaluate((el) => getComputedStyle(el).backgroundColor);
    await button.hover();
    await settleTransitions(page);
    await expect(button).toHaveCSS('text-decoration-line', 'underline');
    await expect(button).toHaveCSS('text-underline-offset', '3px');
    await expect(button).toHaveCSS('background-color', fill);
  });
}

test('a primary press drops the label immediately and still clicks 1 px inside the top edge', async ({
  page,
}) => {
  await openContractFixture(page, 'selection', { stylesheet: true, heading: 'Aufträge auswählen' });
  const button = page.getByRole('button', { name: 'Auftrag anlegen' });
  const box = await button.boundingBox();
  if (!box) throw new Error('The primary button must be visible.');
  const labelTop = () =>
    button.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect().top;
    });
  const top = await labelTop();
  await page.mouse.move(box.x + box.width / 2, box.y + 1);
  await settleTransitions(page);
  await expect(button).toHaveCSS('text-decoration-line', 'none');
  await expect(button).toHaveCSS('background-color', 'rgb(255, 174, 92)');
  await page.mouse.down();
  expect(await labelTop()).toBe(top + 2);
  await expect(button).toHaveCSS('background-color', 'rgb(255, 153, 60)');
  await page.mouse.up();
  await expect(page.getByRole('dialog', { name: 'Auftrag anlegen' })).toBeVisible();
});

for (const reduced of [false, true]) {
  test(`the bulk bar ${reduced ? 'only fades with reduced motion' : 'rises while fading in'}`, async ({
    page,
  }) => {
    if (reduced) await switchScheme(page, 'light', { reducedMotion: 'reduce' });
    await openContractFixture(page, 'selection', {
      stylesheet: true,
      heading: 'Aufträge auswählen',
      extraCss: '[role="toolbar"] { animation-play-state: paused; }',
    });
    const bar = page.getByRole('toolbar', { name: 'Ausgewählte Aufträge' });
    const motion = await bar.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        duration: style.animationDuration,
        opacity: style.opacity,
        rise: new DOMMatrixReadOnly(style.transform).m42,
      };
    });
    expect(motion).toEqual({ duration: reduced ? '0.12s' : '0.18s', opacity: '0', rise: reduced ? 0 : 12 });
  });
}

for (const width of [375, 700, 1280]) {
  test(`at ${width} px a destructive form keeps its warning visible and locks the alternative during submit`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'form-read', { stylesheet: true, heading: 'Rückruf vorbereiten' });
    const opener = page.getByRole('button', { name: 'Entwurf verwerfen' });
    await opener.click();
    const dialog = page.getByRole('dialog');
    const warning = dialog.getByText('Das lässt sich nicht rückgängig machen.');
    await expect(warning).toBeVisible();
    await expect(warning).toHaveCSS('position', 'static');
    const footer = dialog.locator('[data-slot="dialog-footer"]');
    await expectDockedActions(footer);
    const alternative = footer.getByRole('button', { name: 'Weiter bearbeiten' });
    const submit = footer.getByRole('button', { name: 'Verwerfen', exact: true });
    await expect(submit).toHaveClass(/\bbg-destructive\b/);
    await expect(alternative).toHaveCSS('border-top-width', '1px');
    const other = await alternative.boundingBox();
    const primary = await submit.boundingBox();
    if (!other || !primary) throw new Error('Both dialog actions must be visible');
    if (width < 768) {
      expect(other.y).toBeGreaterThanOrEqual(primary.y + primary.height);
      expect(other.width).toBe(primary.width);
      expect(other.height).toBe(44);
    } else expect(other.x + other.width).toBeLessThanOrEqual(primary.x);
    await alternative.click();
    await expect(opener).toBeFocused();
    expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
    await opener.click();
    await submit.click();
    await expect(alternative).toBeDisabled();
    await answerHeldWrite(page, 'lost');
    await expect(alternative).toBeEnabled();
  });
}

for (const width of [375, 1280]) {
  test(`at ${width} px the picker icon and taller phone controls apply only at form density`, async ({
    page,
  }) => {
    await openFoundation(page, width);
    const plain = page.getByLabel('SelectWithCreate');
    await expect(plain.locator('svg')).toHaveCount(1);
    await expect(plain).toHaveCSS('padding-left', '12px');
    await expect(plain).toHaveCSS('height', '36px');
    await expect(page.getByLabel('DatePicker', { exact: true })).toHaveCSS('height', '36px');
    await expect(page.getByLabel('TimeInput', { exact: true })).toHaveCSS('height', '36px');
    await openContractFixture(page, 'form-read', { stylesheet: true, heading: 'Rückruf vorbereiten' });
    const height = width === 375 ? '44px' : '36px';
    await expect(page.getByRole('group', { name: 'Geplantes Datum' })).toHaveCSS('height', height);
    await expect(page.getByRole('group', { name: 'Geplante Uhrzeit' })).toHaveCSS('height', height);
    await page.getByRole('button', { name: 'Planung öffnen' }).click();
    const picker = page.getByRole('combobox', { name: 'Kontakt' });
    await expect(picker.locator('svg')).toHaveCount(2);
    await expect(picker).toHaveCSS('padding-left', '10px');
    await expect(picker).toHaveCSS('height', height);
  });

  test(`at ${width} px the tabbed dialog submits only its available form and keeps focus inside while saving`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'form-read', { stylesheet: true, heading: 'Rückruf vorbereiten' });
    const opener = page.getByRole('button', { name: 'Planung öffnen' });
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Eintrag anlegen' });
    const body = dialog.locator('[data-slot="dialog-body"]');
    const actions = dialog.locator('[data-slot="dialog-footer"]');
    await expect(dialog.locator('form')).toHaveCount(1);
    await expect(body).toHaveCount(1);
    await expectDockedActions(actions);
    await expect(body.getByRole('heading')).toHaveText(['Planung', 'Angaben']);
    await expect(dialog).toHaveCSS('width', width === 375 ? '375px' : '930px');
    expect(await body.evaluate((node) => node.scrollWidth)).toBe(
      await body.evaluate((node) => node.clientWidth),
    );
    const title = body.getByRole('textbox', { name: 'Titel' });
    await expect(title).toHaveCSS('padding-left', '10px');
    await expect(title).toHaveCSS('height', width === 375 ? '44px' : '36px');
    const submit = actions.getByRole('button', { name: 'Einsatz anlegen' });
    await expect(submit).toHaveCSS('height', width === 375 ? '52px' : '36px');
    await expect(submit).toBeDisabled();
    await expect(submit).toHaveAccessibleDescription('Die Einsatzorte werden noch geladen.');
    await title.fill('Prüfung');
    await title.press('Enter');
    await dialog.locator('form').evaluate((form) => {
      if (!(form instanceof HTMLFormElement)) throw new Error('Expected the active form');
      form.requestSubmit();
    });
    expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);

    await body.getByText('Priorität', { exact: true }).click();
    const low = body.getByRole('radio', { name: 'Niedrig' });
    await expect(low).toBeFocused();
    await expect(body.getByRole('radio', { checked: true })).toHaveCount(0);
    await body.getByText('Mittel', { exact: true }).click();
    const team = body.getByRole('combobox', { name: 'Team' });
    await team.focus();
    await page.keyboard.press('Tab');
    const middle = body.getByRole('radio', { name: 'Mittel' });
    await expect(middle).toBeFocused();
    await middle.press('ArrowRight');
    await expect(body.getByRole('radio', { name: 'Hoch' })).toBeChecked();
    await page.keyboard.press('Tab');
    const minus = body.getByRole('button', { name: /verringern/ });
    await expect(minus).toBeFocused();
    await expect(minus).toHaveCSS('width', width === 375 ? '44px' : '34px');
    await minus.click();
    const duration = body.getByRole('textbox', { name: 'Geschätzte Dauer' });
    await expect(duration).toHaveValue('15,5');
    await duration.fill('1,5');
    await duration.press('ArrowUp');
    await expect(duration).toHaveValue('2');
    await body.getByRole('button', { name: /erhöhen/ }).click();
    await expect(duration).toHaveValue('2,5');
    await duration.clear();
    await duration.pressSequentially('2,5');
    await duration.blur();
    await expect(duration).toHaveValue('2,5');
    await expect(duration).toHaveAttribute('data-minutes', '150');
    const frame = duration.locator('..');
    const frameWidth = await frame.evaluate((node) => node.clientWidth);
    const edits = (await duration.getAttribute('data-edits')) ?? '';
    await frame.click({ position: { x: frameWidth - 8, y: 8 } });
    await expect(duration, 'the free end of the frame leads into the number').toBeFocused();
    await duration.blur();
    await expect(duration, 'leaving the field untouched is no edit').toHaveAttribute('data-edits', edits);
    await frame.click({ position: { x: frameWidth - 8, y: 8 } });
    await page.keyboard.type('5');
    await expect(duration).toHaveValue('2,55');
    await duration.fill('2,5');

    const note = dialog.getByRole('tab', { name: 'Notiz' });
    await note.click();
    await expect(duration).toHaveCount(0);
    await title.press('Enter');
    await expect(dialog).toHaveAttribute('aria-busy', 'true');
    await expect(dialog.getByRole('button', { name: 'Schließen' })).toBeDisabled();
    await expect(body.locator('[inert] [role=tablist]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await answerHeldWrite(page, 'lost');
    await expect(title).toHaveAccessibleDescription('Prüfe den Titel.');
    await expect(dialog.getByRole('alert')).toHaveCount(1);
    await expect(title).toHaveValue('Prüfung');
    await expect(dialog.getByRole('textbox', { name: 'Beschreibung' })).toBeEditable();
    await page.keyboard.press('Escape');
    await expect(opener).toBeFocused();
  });
}

test('radio circles and their labels answer touch-down in the first frame unless locked', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'customer-create', { stylesheet: true });
  await page.getByRole('button', { name: 'Kunde hinzufügen' }).click();
  const dialog = page.getByRole('dialog');
  const group = dialog.getByRole('radiogroup', { name: 'Typ' });
  const session = await page.context().newCDPSession(page);
  const layers = '[role="dialog"]';
  const changesOnTouch = async (target: Locator) => {
    const { point } = await target.evaluateAll(interactionGeometry);
    if (!point) throw new Error('The radio or its label is unreachable.');
    const armed = await armPress(target, { ...point, layers });
    expect(armed.point).toEqual(point);
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    const sample = await samplePress(page, { cancelMouse: false });
    await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await releasePress(page, layers);
    expect(sample.missed).toBeNull();
    return sample.after !== sample.before;
  };
  const selected = group.getByRole('radio', { name: 'Privat' });
  await expect(selected).toBeChecked();
  const label = group.getByText('Privat', { exact: true });
  expect(await changesOnTouch(label), 'selected label').toBe(true);
  expect(await changesOnTouch(selected), 'selected radio').toBe(true);
  expect(await changesOnTouch(group.getByRole('radio', { name: 'Gewerblich' })), 'other radio').toBe(true);
  await expect(selected).toBeChecked();
  await dialog.getByLabel('Name').fill('Erika Musterfrau');
  await dialog.getByRole('button', { name: 'Kunde hinzufügen' }).click();
  await expect(selected).toBeDisabled();
  expect(await changesOnTouch(label), 'locked label').toBe(false);
  expect(await changesOnTouch(selected), 'locked radio').toBe(false);
});

test('a stacked radio group puts each option below the one before it', async ({ page }) => {
  await openFoundation(page, 1280);
  const corners = (name: string) =>
    page
      .getByRole('radiogroup', { name, exact: true, includeHidden: true })
      .locator('input')
      .evaluateAll((radios) =>
        radios.map((radio) => {
          const { x, y } = radio.getBoundingClientRect();
          return { x, y };
        }),
      );
  const [first, second] = await corners('Auswahl untereinander');
  expect(second?.x).toBe(first?.x);
  expect(second?.y).toBeGreaterThan(first?.y ?? Infinity);
  const [left, right] = await corners('Auswahl');
  expect(right?.y).toBe(left?.y);
  expect(right?.x).toBeGreaterThan(left?.x ?? Infinity);
});

test('a pending secondary action guards the entire read dialog and only that action spins', async ({
  page,
}) => {
  await openContractFixture(page, 'form-read', { stylesheet: true, heading: 'Rückruf vorbereiten' });
  const opener = page.getByRole('button', { name: 'Details öffnen' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Details' });
  const copy = dialog.getByRole('button', { name: 'Übernehmen' });
  const edit = dialog.getByRole('button', { name: 'Bearbeiten' });
  await copy.click();
  await expect(copy).toHaveAttribute('aria-busy', 'true');
  await expect(edit).toBeDisabled();
  await expect(edit).not.toHaveAttribute('aria-busy', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await answerHeldWrite(page, null);
  await expect(edit).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
});

test.describe('form dialog examples', () => {
  test.use({ deviceScaleFactor: 2 });
  for (const width of [375, 1280, 1920]) {
    for (const scheme of ['light', 'dark'] as const) {
      test(`at ${width} px the dialog keeps its fields and footer inside the viewport in ${scheme} mode`, async ({
        page,
      }, testInfo) => {
        await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
        await openContractFixture(page, 'form-read', {
          stylesheet: true,
          extraCss: appFonts(),
          heading: 'Rückruf vorbereiten',
        });
        const folder = join(
          process.env.WERKFLOW_UI_CONTRACT_RUN_DIRECTORY ?? testInfo.outputDir,
          'grundlagen',
        );
        const dialog = page.getByRole('dialog');
        const body = dialog.locator('[data-slot="dialog-body"]');
        const capture = async (state: string) => {
          await settleTransitions(page);
          await page.screenshot({
            path: join(folder, `form-${state}-${width}-${scheme}.png`),
            animations: 'disabled',
          });
        };
        await page.getByRole('button', { name: 'Planung laden' }).click();
        await switchScheme(page, scheme);
        await showAppFonts(page);
        await capture('loading');
        const submitSlot = dialog
          .locator('[data-slot="dialog-footer"] [data-slot="skeleton"]')
          .filter({ hasText: 'Einsatz anlegen' });
        const loadingSubmit = await submitSlot.boundingBox();
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'Planung öffnen' }).click();
        const title = dialog.getByRole('textbox', { name: 'Titel' });
        await dialog.getByRole('radio', { name: 'Mittel' }).check();
        await body.evaluate((node) => node.scrollTo(0, 0));
        await title.fill('Heizung prüfen');
        await expectDockedActions(dialog.locator('[data-slot="dialog-footer"]'));
        expect(
          await dialog.evaluate((node) => node.scrollHeight - node.clientHeight),
          'only the fields scroll, never the frame with the title',
        ).toBe(0);
        await expect(title).toHaveCSS('width', width === 375 ? '343px' : '880px');
        await capture('fields');
        const submit = dialog.getByRole('button', { name: 'Einsatz anlegen' });
        expect(await submit.boundingBox()).toEqual(loadingSubmit);
        const main = page.getByRole('main', { includeHidden: true });
        const controls = body.locator('label, input, button, textarea');
        const positions = () =>
          controls.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
        const office = await positions();
        await main.evaluate((node) => node.setAttribute('data-field-worker', ''));
        await capture('employee');
        expect(await positions()).toEqual(office);
        await main.evaluate((node) => node.removeAttribute('data-field-worker'));
        await dialog.getByRole('radio', { name: 'Mittel' }).focus();
        await body.evaluate((node) => node.scrollTo(0, node.scrollHeight));
        const lastField = dialog.getByRole('textbox', { name: 'Nummer' });
        await expect(lastField).toBeInViewport();
        // Scroll offsets round to a CSS pixel even when the field ends halfway through one.
        const edge = await body.evaluate((node) => Math.round(node.getBoundingClientRect().bottom));
        const end = await lastField.evaluate((node) => Math.round(node.getBoundingClientRect().bottom));
        expect(edge - end, 'the space above the docked divider scrolls with the fields').toBe(28);
        await capture('options');
        const step = dialog.getByRole('button', { name: /verringern/ });
        const stepSize = width === 375 ? '44px' : '34px';
        await expect(step).toHaveCSS('width', stepSize);
        await expect(step).toHaveCSS('height', stepSize);
        for (const button of [step, dialog.getByRole('button', { name: /erhöhen/ })]) {
          const edges = await button.evaluate((node) => {
            const { x, width, top, bottom } = node.getBoundingClientRect();
            return [top + 0.5, bottom - 0.5].map((y) =>
              node.contains(document.elementFromPoint(x + width / 2, y)),
            );
          });
          expect(edges, 'the frame must not clip either edge of the step target').toEqual([true, true]);
        }
        const unit = body.getByText('Std.', { exact: true });
        const hours = body.getByRole('textbox', { name: 'Geschätzte Dauer' });
        await expect(unit).toHaveCSS(
          'font-size',
          await hours.evaluate((node) => getComputedStyle(node).fontSize),
        );
        const description = body.getByRole('textbox', { name: 'Beschreibung' });
        await expect(description).toHaveCSS('height', width === 375 ? '88px' : '74px');
        await expect(description).toHaveCSS('resize', 'none');
        const reason = dialog.getByText('Die Einsatzorte werden noch geladen.');
        await expect(reason).toBeInViewport();
        const bodyBottom = await body.evaluate((node) => node.getBoundingClientRect().bottom);
        expect(await reason.evaluate((node) => node.getBoundingClientRect().top)).toBeGreaterThan(bodyBottom);
        const line = await body.evaluate((node) => node.nextElementSibling?.getBoundingClientRect().top);
        expect(line, 'scrolled fields must end at the line above the actions').toBeGreaterThan(
          bodyBottom - 1,
        );
        await dialog.getByRole('tab', { name: 'Notiz' }).click();
        await title.press('Enter');
        await expect(dialog).toHaveAttribute('aria-busy', 'true');
        await capture('pending');
        await answerHeldWrite(page, 'lost');
        await expect(title).toHaveAccessibleDescription('Prüfe den Titel.');
        await description.hover();
        await capture('error');
        const titleBottom = await title.evaluate((node) => node.getBoundingClientRect().bottom);
        expect(await dialog.getByRole('alert').evaluate((node) => node.getBoundingClientRect().top)).toBe(
          titleBottom + 12,
        );
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'Details öffnen' }).click();
        await expectDockedActions(dialog.locator('[data-slot="dialog-footer"]'));
        await capture('actions');
      });
    }
  }
});
