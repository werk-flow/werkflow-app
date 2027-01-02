import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { grundlagenFindings } from '../../lib/testing/drift/grundlagen';
import { grundlagenReference, placeGrundlagenProbes } from '../audit/support/drift/registry';
import { expectPrimaryActions } from '../audit/support/primary-actions';
import { appFonts } from './app-fonts';
import { discardDialogEdits, expectDockedActions } from './dialog-actions';
import { answerHeldWrite, openContractFixture } from './open-fixture';
import { settleTransitions, switchScheme } from '../../lib/testing/scheme';

/** Opens the page with its fonts and every staged layer in place, and collects what the browser reports. */
async function openFoundation(page: Page, width: number): Promise<string[]> {
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') failures.push(message.text());
  });
  await page.setViewportSize({ width, height: 900 });
  await openContractFixture(page, 'foundation', {
    stylesheet: true,
    // The open alert dialog takes the pointer from the rest of the page; the hover step needs it.
    extraCss: `${appFonts()} body { pointer-events: auto !important; }`,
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

    test('a table of fields keeps its order for Tab and its labels, and an error describes its own field', async () => {
      const fields = page.getByRole('region', { name: 'Felder' });
      const labels = ['Stundensatz (€)', 'Zuschlag (%)', 'Text auf der Rechnung', 'Kostenstelle'];
      const field = (label: string, name: string) =>
        fields.getByLabel(`${label} für ${name}`, { exact: true }).filter({ visible: true });
      const refusedRow = 'Notdienst an Sonn- und Feiertagen';
      const names = ['Montage', refusedRow, 'Wartung'];
      // All rows are read at once: the page is long, and every single look at it takes its time.
      const measured = await fields
        .getByLabel(new RegExp(` für (${names.join('|')})$`))
        .filter({ visible: true })
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')));
      expect(measured).toEqual(names.flatMap((name) => labels.map((label) => `${label} für ${name}`)));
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
      // A field finds a problem itself when it is left, and takes it back once the value is right.
      const rate = field('Stundensatz (€)', 'Montage');
      await rate.fill('abc');
      await rate.press('Tab');
      await expect(rate).toHaveAttribute('aria-invalid', 'true');
      await rate.fill('62,00');
      await rate.press('Tab');
      await expect(rate).not.toHaveAttribute('aria-invalid');
      if (width === 1280) return;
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
}

test('the form shows a notice without actions and keeps Back usable on a failed refresh', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'form-read', { stylesheet: true, heading: 'Rückruf vorbereiten' });
  const root = page.getByRole('main').locator(':scope > [data-pattern="form"]');
  const fields = root.locator('[data-pattern-region="fields"]');
  const actions = root.locator('[data-pattern-region="actions"]');
  const back = root.getByRole('link', { name: 'Anfragen' });
  const advance = page.getByRole('button', { name: 'Lesestatus ändern' });
  const line = fields.locator('[data-slot="skeleton"]');
  await expect(line).toBeVisible();
  await expect(actions).toHaveCount(0);
  await advance.click();
  await expect(fields).toHaveText('Für diese Anfrage ist kein Rückruf vorgesehen.');
  await expect(line).toHaveCount(0);
  await expect(actions).toHaveCount(0);
  await expect(back).toBeVisible();

  await advance.click();
  const skeleton = actions.locator('[data-slot="skeleton"]');
  await expect(skeleton).toHaveCount(1);
  await advance.click();
  const save = actions.getByRole('button', { name: 'Speichern' });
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
    const first = bar.getByRole('button', { name: 'Einplanen' });
    const clear = bar.getByRole('button', { name: 'Auswahl aufheben' });
    const more = bar.getByRole('button', { name: 'Weitere Aktionen' });
    await expect(bar).toBeInViewport({ ratio: 1 });
    await placeGrundlagenProbes(page);
    expect(await grundlagenFindings(page, grundlagenReference().glyphs, 'main')).toEqual([]);
    if (width === 375) {
      await expect(phoneSlot).toHaveCount(0);
      await expect(create).toHaveCount(0);
      await expect(first.locator('span')).toBeVisible();
      await expect(bar.getByRole('button')).toHaveCount(3);
      await more.click();
      await page.getByRole('menuitem', { name: 'Exportieren' }).click();
    } else {
      await expect(create).toBeVisible();
      await expect(first.locator('span')).toBeVisible();
      await expect(more).toHaveCount(0);
      await bar.getByRole('button', { name: 'Exportieren' }).click();
    }
    const dialog = page.getByRole('dialog', { name: 'Exportieren' });
    await expect(dialog).toHaveAttribute('data-pattern', 'dialog');
    const body = dialog.locator('[data-pattern-region="body"]');
    await expect(body).toContainText('Pumpe tauschen');
    const footer = dialog.locator('[data-pattern-region="actions"]');
    await expect(footer).toHaveCount(1);
    await expect(footer.getByRole('button')).toHaveCount(2);
    await expectDockedActions(footer);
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
      // A selection arriving while the disappearing action has focus needs a keyboard target.
      await row.evaluate((node) => {
        if (node instanceof HTMLElement) node.click();
      });
      await expect(clear).toBeFocused();
      await clear.press('Enter');
      await expect(create).toBeFocused();
    }
    expect(await row.evaluate((el) => el.getBoundingClientRect().top)).toBe(top);
    await row.click();
    await expect(bar.locator('[data-pattern-region="count"]')).toHaveText('1 ausgewählt');
  });
}

// Two 50-row document pages (files and folders) and the longest registered label.
test('the longest selection action stays in view on a phone and keeps the last row clear', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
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
  const more = bar.getByRole('button', { name: 'Weitere Aktionen' });
  await expect(first).toBeVisible();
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

test('a primary press still clicks 1 px inside the top edge', async ({ page }) => {
  await openContractFixture(page, 'selection', { stylesheet: true, heading: 'Aufträge auswählen' });
  const button = page.getByRole('button', { name: 'Auftrag anlegen' });
  const box = await button.boundingBox();
  if (!box) throw new Error('The primary button must be visible.');
  await page.mouse.move(box.x + box.width / 2, box.y + 1);
  await settleTransitions(page);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.getByRole('dialog', { name: 'Auftrag anlegen' })).toBeVisible();
});

test('a destructive form keeps its warning visible and locks the alternative during submit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'form-read', { stylesheet: true, heading: 'Rückruf vorbereiten' });
  const opener = page.getByRole('button', { name: 'Entwurf verwerfen' });
  await opener.click();
  const dialog = page.getByRole('dialog');
  const warning = dialog.getByText('Das lässt sich nicht rückgängig machen.');
  await expect(warning).toBeVisible();
  const footer = dialog.locator('[data-slot="dialog-footer"]');
  await expectDockedActions(footer);
  const alternative = footer.getByRole('button', { name: 'Weiter bearbeiten' });
  const submit = footer.getByRole('button', { name: 'Verwerfen', exact: true });
  await alternative.click();
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
  await opener.click();
  await submit.click();
  await expect(alternative).toBeDisabled();
  await answerHeldWrite(page, 'lost');
  await expect(alternative).toBeEnabled();
});

test('the tabbed dialog submits only its available form and keeps focus inside while saving', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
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
  const title = body.getByRole('textbox', { name: 'Titel' });
  const submit = actions.getByRole('button', { name: 'Einsatz anlegen' });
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
  await discardDialogEdits(page);
  await expect(opener).toBeFocused();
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
