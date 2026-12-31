import { expect, test } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { expectDialogFits, expectTouchTargets } from '../audit/support/layout-measure';
import { interactionTargets } from '../../lib/testing/interaction-audit/browser';
import { interactionRoot, measureInteractions } from '../../lib/testing/interaction-audit/measure';
import { switchScheme } from '../../lib/testing/scheme';
import { loadContractBundle } from './open-fixture';

test.beforeEach(async ({ page }, testInfo) => {
  assertWorkspaceTestLock();
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run the styled contracts through test:ui.');
  await page.route('http://localhost/ui-contracts', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto('http://localhost/ui-contracts');
  await page.addStyleTag({ path: css });
  const fixture =
    testInfo.annotations.find((entry) => entry.type === 'fixture')?.description ?? 'presentation';
  await page.evaluate((selection) => {
    if (selection !== 'presentation' && selection !== 'interaction-registry' && selection !== 'list-drafts')
      throw new Error('Unknown styled presentation fixture');
    window.uiContractFixture = selection;
  }, fixture);
  await loadContractBundle(page);
});

for (const scheme of ['light', 'dark'] as const) {
  test(
    `highlighted menu items answer on touch-down in ${scheme}`,
    { annotation: { type: 'fixture', description: 'interaction-registry' } },
    async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await switchScheme(page, scheme);
      await page.getByRole('button', { name: 'Weitere Aktionen', exact: true }).click();
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      await page.getByRole('menuitem', { name: 'Bearbeiten', exact: true }).hover();
      expect(
        await measureInteractions(page, { role: 'employee', id: 'registry-menu', width: 375, scheme }, menu),
      ).toEqual([]);
    },
  );

  test(
    `registry actions answer on touch-down in ${scheme}`,
    {
      annotation: { type: 'fixture', description: 'interaction-registry' },
    },
    async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await switchScheme(page, scheme);
      await expect(page.getByRole('tab', { name: 'Tag', exact: true })).toBeEnabled();
      const breaches = await measureInteractions(
        page,
        { role: 'employee', id: 'registry', width: 375, scheme },
        page.getByRole('region', { name: 'Aktionen', exact: true }),
      );
      expect(breaches.filter((key) => key.startsWith('press|'))).toEqual([]);
      await expect(
        page.getByRole('region', { name: 'Aktionen', exact: true }).locator('[data-pressed]'),
      ).toHaveCount(0);
      await expect(page.getByRole('checkbox', { name: 'Bestätigt' })).toBeChecked();
    },
  );

  test(
    `a banner's action and close answer on touch-down in ${scheme}`,
    { annotation: { type: 'fixture', description: 'interaction-registry' } },
    async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await switchScheme(page, scheme);
      const banner = page.getByRole('region', { name: 'Hinweis', exact: true });
      await expect(banner.getByRole('button', { name: 'Hinweis schließen', exact: true })).toBeVisible();
      expect(
        await measureInteractions(page, { role: 'admin', id: 'banner', width: 1280, scheme }, banner),
      ).toEqual([]);
    },
  );
}

test(
  "a field worker's card title keeps a 44 px link and still ends after one line",
  { annotation: { type: 'fixture', description: 'interaction-registry' } },
  async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const link = page
      .getByRole('region', { name: 'Hauptbereich', exact: true })
      .getByRole('link', { name: /^Wartung Heizkreisverteiler/ });
    const box = await link.boundingBox();
    if (!box) throw new Error('The card title link is rendered.');
    expect(box.height).toBeGreaterThanOrEqual(44);
    const text = await link.evaluate((element) => {
      const span = element.firstElementChild?.firstElementChild;
      if (!(span instanceof HTMLElement)) throw new Error('The title text is one element.');
      const lineHeight = parseFloat(getComputedStyle(span).lineHeight);
      const pill = span.nextElementSibling?.firstElementChild;
      if (!pill) throw new Error('The title has a short status pill.');
      return {
        gap: pill.getBoundingClientRect().left - span.getBoundingClientRect().right,
        size: getComputedStyle(span).fontSize,
        lines: Math.round(span.getBoundingClientRect().height / lineHeight),
        clamped: span.scrollWidth > span.clientWidth && getComputedStyle(span).textOverflow === 'ellipsis',
        overflowsLink: span.getBoundingClientRect().right > element.getBoundingClientRect().right + 0.5,
        // A long unbreakable token must break inside the title, never widen the link past it.
        overflowsTitle:
          element.getBoundingClientRect().right >
          (element.parentElement?.getBoundingClientRect().right ?? 0) + 0.5,
      };
    });
    expect(text).toEqual({
      gap: 12,
      size: '15px',
      lines: 1,
      clamped: true,
      overflowsLink: false,
      overflowsTitle: false,
    });
  },
);

test(
  'a new job, project or customer keeps its phone row height from draft to confirmed, and a draft opens nothing',
  { annotation: { type: 'fixture', description: 'list-drafts' } },
  async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    for (const kind of ['Auftrag', 'Projekt', 'Kunde']) {
      const row = (state: string) => page.getByRole('region', { name: `${kind} ${state}`, exact: true });
      const heights = await Promise.all(
        ['Entwurf', 'Speichern', 'Bestätigt'].map(async (state) => {
          const box = await row(state).boundingBox();
          if (!box) throw new Error(`The row „${kind} ${state}“ is rendered.`);
          return box.height;
        }),
      );
      expect(new Set(heights).size, `${kind}: ${heights.join(', ')} px`).toBe(1);
      // The record does not exist yet: no link to read, to tab to or to preload.
      await expect(row('Entwurf').locator('a, [href], [tabindex]')).toHaveCount(0);
      await expect(row('Bestätigt').getByRole('link').filter({ visible: true })).toHaveCount(1);
    }
  },
);

test(
  'employee controls retain 44 px targets outside the main region, including portals',
  {
    annotation: { type: 'fixture', description: 'interaction-registry' },
  },
  async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.getByRole('tab', { name: 'Tag', exact: true })).toBeEnabled();
    const targets = await interactionTargets(interactionRoot(page));
    expect(targets.filter((target) => !target.hidden && (target.small || target.smallText))).toEqual([]);
    expect(
      await page.getByRole('checkbox', { name: 'Bestätigt' }).evaluate((element) => {
        const mark = getComputedStyle(element, '::before');
        return { width: mark.width, height: mark.height };
      }),
    ).toEqual({ width: '16px', height: '16px' });
  },
);

for (const hasTouch of [true, false]) {
  test.describe(`844 px with a ${hasTouch ? 'touch pointer' : 'mouse'}`, () => {
    test.use({ hasTouch, viewport: { width: 844, height: 390 } });

    test(
      'only field workers using touch get larger registry targets',
      { annotation: { type: 'fixture', description: 'interaction-registry' } },
      async ({ page }) => {
        const calendar = page.getByRole('button', { name: 'Kalender', exact: true });
        await expect(calendar).toBeEnabled();
        if (hasTouch) {
          await expectTouchTargets(interactionRoot(page), 'employee at 844 px');
          await expect(page.getByRole('region', { name: 'Ansicht' }).getByRole('tablist')).toHaveCSS(
            'height',
            '44px',
          );
          const cdp = await page.context().newCDPSession(page);
          for (const standard of [14, 18]) {
            await cdp.send('Page.setFontSizes', { fontSizes: { standard } });
            await expectTouchTargets(interactionRoot(page), `employee at 844 px with ${standard}px font`);
            await expect(calendar).toHaveCSS('height', standard === 14 ? '44px' : '49.5px');
          }
          await cdp.send('Page.setFontSizes', { fontSizes: { standard: 16 } });
          await page.getByRole('region', { name: 'Hauptbereich' }).evaluate((region) => {
            region.removeAttribute('data-field-worker');
          });
        }
        await expect(calendar).toHaveCSS('height', '30px');
      },
    );
  });
}

test(
  'a portalled selection keeps its search text at 16 px and its actions at 44 px',
  {
    annotation: { type: 'fixture', description: 'interaction-registry' },
  },
  async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('combobox', { name: 'Fachbereich' }).click();
    const popup = page.getByRole('dialog');
    await expect(page.getByRole('listbox', { name: 'Fachbereich' })).toBeVisible();
    const identity = { role: 'employee', id: 'selection', width: 375, scheme: 'light' };
    expect(await measureInteractions(page, identity, popup)).toEqual([]);
    await popup.getByRole('textbox', { name: 'Fachbereich suchen' }).fill('Ku');
    expect(await measureInteractions(page, identity, popup)).toEqual([]);
  },
);

test('a page header and its body share the page inset at every width', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Seitenkopf' });
  const header = section.locator('[data-page-header]');
  const body = section.locator('[data-page-body]');
  const summary = section.getByText('Zwei Mitarbeiter');
  for (const [width, inset, top] of [
    [375, 16, 4],
    [1280, 32, 28],
    [1920, 40, 32],
  ] as const) {
    await page.setViewportSize({ width, height: 812 });
    await expect(header).toHaveCSS('padding-top', top + 'px');
    await expect(header).toHaveCSS('border-bottom-width', '0px');
    for (const region of [header, body]) {
      await expect(region).toHaveCSS('padding-left', inset + 'px');
      await expect(region).toHaveCSS('padding-right', inset + 'px');
    }
    await expect(summary).toHaveCSS('border-top-width', width === 375 ? '1px' : '0px');
    await expect(section.getByRole('button', { name: 'Hinzufügen' })).toBeVisible();
  }
});

test('a wrapped row of five actions follows the whole desktop title block', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 812 });
  const header = page.getByRole('region', { name: 'Viele Aktionen' });
  const title = await header.getByRole('heading', { name: 'Inventar' }).boundingBox();
  const summary = await header.getByText('Ein Artikel').boundingBox();
  const action = await header
    .getByRole('button', { name: 'Artikel aus einer Datei importieren', exact: true })
    .boundingBox();
  if (!title || !summary || !action) throw new Error('Missing header geometry');
  expect(summary.y - (title.y + title.height)).toBe(4);
  expect(action.y).toBeGreaterThanOrEqual(summary.y + summary.height);
});

test('phone page actions wrap before they split the eyebrow', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const header = page.getByRole('region', { name: 'Supportkopf' });
  const eyebrow = header.getByText('WerkFlow Support');
  const label = await eyebrow.boundingBox();
  const title = await header.getByRole('heading', { name: 'Meldungen' }).boundingBox();
  const action = await header.getByRole('button', { name: 'Aktualisieren', exact: true }).boundingBox();
  if (!label || !title || !action) throw new Error('Missing header geometry');
  expect(label.height).toBe(await eyebrow.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight)));
  expect(action.y).toBeGreaterThanOrEqual(title.y + title.height);
  expect(await header.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
});

test('phone page headings keep their word intact and actions wrap below', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const header = page.getByRole('region', { name: 'Seitenkopf' });
  const title = header.getByRole('heading', { name: 'Mitarbeiter' });
  const titleBox = await title.boundingBox();
  const actionBox = await header.getByRole('button', { name: 'Hinzufügen' }).boundingBox();
  if (!titleBox || !actionBox) throw new Error('Missing header geometry');
  expect(titleBox.height).toBeLessThan(32);
  expect(actionBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
  expect(await header.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
});

for (const propsFirst of [false, true]) {
  test(`location reconciliation suppresses the confirmed placeholder, props first: ${propsFirst}`, async ({
    page,
  }) => {
    const region = page.getByRole('region', { name: 'Lagerabgleich' });
    await region.getByRole('button', { name: 'Anlegen beginnen' }).click();
    await expect(region.getByRole('status', { name: 'Lager wird angelegt', exact: true })).toBeVisible();
    for (const action of propsFirst
      ? ['Serverliste erhalten', 'Antwort erhalten']
      : ['Antwort erhalten', 'Serverliste erhalten']) {
      await region.getByRole('button', { name: action }).click();
    }
    await expect(region.getByRole('heading', { name: 'Servicefahrzeug' })).toHaveCount(1);
    await expect(region.getByRole('status', { name: 'Lager wird angelegt', exact: true })).toHaveCount(0);
  });
}

test('replacements animate with only one live actionable banner; stale dismissal cannot remove the new one', async ({
  page,
}) => {
  await page.clock.install();
  await page.getByRole('button', { name: 'Erster Hinweis', exact: true }).click();
  await page.getByRole('button', { name: 'Ausblenden', exact: true }).click();
  await page.getByRole('button', { name: 'Zweiter Hinweis', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(page.getByRole('alert')).toContainText('Zweiter Hinweis');
  await page.clock.fastForward(200);
  await expect(page.getByRole('button', { name: 'Hinweis schließen' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Weiter', exact: true }).click();
  await page.clock.fastForward(200);
  await expect(page.getByRole('alert')).toContainText('Aktion abgeschlossen');
});

for (const width of [375, 1280]) {
  test(`a banner action stacks below its full-width message on a phone and stays beside it from sm up at width ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.getByRole('button', { name: 'Langer Hinweis', exact: true }).click();
    const banner = page.getByRole('alert');
    const message = banner.getByText(
      'Deine Einsätze von heute sind auf diesem Gerät nicht für offline gespeichert.',
    );
    await expect(message).toBeVisible();
    // The banner slides in: boxes read one after the other must not catch it at different heights.
    await banner.evaluate((element) =>
      Promise.all(element.getAnimations().map((animation) => animation.finished)),
    );
    const messageBox = await message.boundingBox();
    const actionBox = await banner.getByRole('button', { name: 'Für offline neu laden' }).boundingBox();
    const close = banner.getByRole('button', { name: 'Hinweis schließen' });
    await expect(close).toHaveCSS('opacity', '1');
    const closeBox = await close.boundingBox();
    if (!messageBox || !actionBox || !closeBox) throw new Error('Missing banner geometry');
    if (width < 640) {
      expect(messageBox.width).toBeGreaterThanOrEqual(200);
      expect(actionBox.y).toBeGreaterThanOrEqual(messageBox.y + messageBox.height);
      expect(Math.abs(actionBox.x - messageBox.x)).toBeLessThan(1);
      expect(closeBox.x).toBeGreaterThanOrEqual(messageBox.x + messageBox.width);
      expect(closeBox.y).toBeLessThanOrEqual(messageBox.y);
    } else {
      expect(actionBox.x).toBeGreaterThanOrEqual(messageBox.x + messageBox.width);
      expect(actionBox.y).toBeLessThan(messageBox.y + messageBox.height);
    }
    // The surface hides the page header beneath it: its fill carries no transparency.
    const fill = await banner
      .locator(':scope > div')
      .evaluate((surface) => getComputedStyle(surface).backgroundColor);
    expect(fill).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
  });
}

test('a banner message with a long unbroken name wraps inside the banner on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: 'Langer Name', exact: true }).click();
  const banner = page.getByRole('alert');
  const messageBox = await banner.getByText('archiviert', { exact: false }).boundingBox();
  const closeBox = await banner.getByRole('button', { name: 'Hinweis schließen' }).boundingBox();
  if (!messageBox || !closeBox) throw new Error('Missing banner geometry');
  expect(messageBox.x + messageBox.width).toBeLessThanOrEqual(closeBox.x);
});

for (const width of [375, 1280]) {
  test(`dialog actions stay separated at viewport width ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.getByRole('button', { name: 'Formular öffnen' }).click();
    const dialog = page.getByRole('dialog');
    const cancel = await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).boundingBox();
    const save = await dialog.getByRole('button', { name: 'Speichern', exact: true }).boundingBox();
    if (!cancel || !save) throw new Error('Missing dialog action geometry');
    if (width < 640) {
      expect(cancel.y - save.y - save.height).toBeGreaterThanOrEqual(8);
      expect(cancel.height).toBeGreaterThanOrEqual(44);
      expect(save.height).toBeGreaterThanOrEqual(44);
    } else {
      expect(save.x - cancel.x - cancel.width).toBeGreaterThanOrEqual(8);
    }
  });
}

test('tabbed dialogs keep their frame and footer while long content scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: 'Formular öffnen' }).click();
  const dialog = page.getByRole('dialog');
  const before = await dialog.boundingBox();
  const footerBefore = await page.getByRole('button', { name: 'Speichern' }).boundingBox();
  expect(footerBefore?.height).toBeGreaterThanOrEqual(44);
  expect(
    (await dialog.getByRole('button', { name: 'Schließen', exact: true }).boundingBox())?.height,
  ).toBeGreaterThanOrEqual(44);
  await page.getByRole('tab', { name: 'Lang', exact: true }).click();
  expect(await dialog.boundingBox()).toEqual(before);
  expect(await page.getByRole('button', { name: 'Speichern' }).boundingBox()).toEqual(footerBefore);
  await expect(page.getByLabel('Zeile 20', { exact: true })).toBeAttached();
  await page.getByLabel('Zeile 20', { exact: true }).focus();
  await expect(page.getByLabel('Zeile 20', { exact: true })).toBeInViewport();
});

for (const width of [375, 1280]) {
  test(`a long confirmation without a scroll body keeps its footer actions in reach at width ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.getByRole('button', { name: 'Lange Bestätigung öffnen' }).click();
    const confirmation = page.getByRole('alertdialog', { name: 'Organisation „Probe“ löschen?' });
    // The content is taller than the layer, so the layer itself scrolls.
    expect(await confirmation.evaluate((layer) => layer.scrollHeight > layer.clientHeight)).toBe(true);
    await expect(confirmation.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
    await expectDialogFits(confirmation, `long confirmation at ${width}`);
    // Focusing the action scrolls the footer into view by itself; the sticky footer must also hold at the top and midway.
    for (const position of [0, 0.5]) {
      await confirmation.evaluate((layer, ratio) => {
        layer.scrollTop = (layer.scrollHeight - layer.clientHeight) * ratio;
      }, position);
      await expectDialogFits(confirmation, `long confirmation at ${width}, scrolled to ${position * 100} %`);
    }
  });
}

test('a failed keyboard confirmation keeps focus on its action and shows the error in reach', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: 'Lange Bestätigung öffnen' }).click();
  const confirmation = page.getByRole('alertdialog', { name: 'Organisation „Probe“ löschen?' });
  const cancel = confirmation.getByRole('button', { name: 'Abbrechen' });
  const confirm = confirmation.getByRole('button', { name: 'Endgültig löschen' });
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(confirm).toBeFocused();
  await page.keyboard.press('Enter');
  // The error appears inside the sticky footer without replacing the actions under the keyboard focus.
  await expect(confirmation.getByRole('alert')).toHaveText('Die Organisation konnte nicht gelöscht werden.');
  await expect(confirmation.getByRole('alert')).toBeInViewport();
  await expect(confirm).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(cancel).toBeFocused();
  await expectDialogFits(confirmation, 'failed long confirmation at 375');
});

test('the shared confirm-and-action dialog stays open while its request runs and on failure, and closes on success', async ({
  page,
}) => {
  const answer = (value: string | null | 'throw') =>
    page.evaluate(
      (sent) => window.uiContractConfirmAnswer?.(sent === 'throw' ? new Error('lost') : sent),
      value,
    );
  await page.getByRole('button', { name: 'Team auflösen' }).click();
  const confirmation = page.getByRole('alertdialog', { name: 'Team „Probe“ auflösen?' });
  const confirm = confirmation.getByRole('button', { name: 'Team auflösen' });
  await confirm.click();
  // Running: busy, and neither Escape nor Abbrechen closes it.
  await expect(confirm).toHaveAttribute('aria-busy', 'true');
  await expect(confirmation.getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(confirmation).toBeVisible();

  await answer('Das Team konnte nicht aufgelöst werden.');
  await expect(confirmation.getByRole('alert')).toHaveText('Das Team konnte nicht aufgelöst werden.');
  await expect(confirm).toBeEnabled();

  // A lost request keeps it open too, with a general sentence.
  await confirm.click();
  await answer('throw');
  await expect(confirmation.getByRole('alert')).toHaveText(
    'Das hat nicht geklappt. Bitte versuche es erneut.',
  );

  await confirm.click();
  await expect(confirmation.getByRole('alert')).toHaveCount(0);
  await answer(null);
  await expect(confirmation).toHaveCount(0);
});

test('a scrolling page body becomes a tab stop while its only reachable control is disabled', async ({
  page,
}) => {
  const section = page.getByRole('region', { name: 'Seitenkörper' });
  const bodyRegion = section.getByRole('region', { name: 'Seiteninhalt' });
  await expect(section.getByRole('button', { name: 'Einziger Knopf' })).toBeEnabled();
  // The enabled button is the keyboard's way in, so the body adds no tab stop of its own.
  await expect(bodyRegion).toHaveCount(0);
  await section.getByRole('button', { name: 'Knopf umschalten' }).click();
  await expect(section.getByRole('button', { name: 'Einziger Knopf' })).toBeDisabled();
  // The button inside the hidden subtree cannot take focus either, so the body must.
  await expect(bodyRegion).toHaveAttribute('tabindex', '0');
  await section.getByRole('button', { name: 'Knopf umschalten' }).click();
  await expect(bodyRegion).toHaveCount(0);
});

test('a page body is a tab stop only while it draws the frame, though the element stays', async ({
  page,
}) => {
  const section = page.getByRole('region', { name: 'Rahmenwechsel' });
  const bodyRegion = section.getByRole('region', { name: 'Seiteninhalt' });
  const switchFrame = section.getByRole('button', { name: 'Rahmen umschalten' });
  await expect(bodyRegion).toHaveCount(0);
  await switchFrame.click();
  await expect(bodyRegion).toHaveAttribute('tabindex', '0');
  await switchFrame.click();
  await expect(bodyRegion).toHaveCount(0);
});

test('a two-minute activity has a readable label and opens from its center', async ({ page }) => {
  const block = page.getByRole('region', { name: 'Kurze Fahrt' }).getByRole('button');
  const box = await block.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(72);
  expect(box?.height).toBeGreaterThanOrEqual(44);
  await expect(block).toContainText('Fahrt');
  await expect(block).toContainText('2');
  await block.click();
  await expect(page.getByLabel('Zeitblock geöffnet')).toHaveText('Ja');
});

for (const opacity of [0, 1]) {
  test(`dialog bounds count an aria-hidden input only when it paints: ${opacity}`, async ({ page }) => {
    await page.setContent(
      `<style>[role=dialog] {position:absolute;left:100px;top:100px;width:200px;height:200px} input {position:absolute;left:-50px;width:44px;height:44px;opacity:${opacity}}</style><div role="dialog"><input aria-hidden="true"></div>`,
    );
    const check = expectDialogFits(page.getByRole('dialog'), 'painted controls stay in their dialog');
    if (opacity === 0) await check;
    else await expect(check).rejects.toThrow('a control leaves');
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(
    `desktop registry actions answer on mouse-down in ${scheme}`,
    { annotation: { type: 'fixture', description: 'interaction-registry' } },
    async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await switchScheme(page, scheme);
      await expect(page.getByRole('tab', { name: 'Tag', exact: true })).toBeEnabled();
      const breaches = await measureInteractions(
        page,
        { role: 'admin', id: 'registry', width: 1280, scheme },
        page.getByRole('region', { name: 'Aktionen', exact: true }),
      );
      expect(breaches.filter((key) => key.startsWith('press|'))).toEqual([]);
    },
  );
}

test(
  'month selection actions answer on touch-down and retain employee targets',
  { annotation: { type: 'fixture', description: 'interaction-registry' } },
  async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: 'Auswahl öffnen', exact: true }).click();
    const popup = page.getByRole('dialog');
    await expect(popup).toBeVisible();
    expect(
      await measureInteractions(
        page,
        { role: 'employee', id: 'month-picker', width: 375, scheme: 'light' },
        popup,
      ),
    ).toEqual([]);
  },
);

for (const scheme of ['light', 'dark'] as const) {
  for (const width of [375, 1280]) {
    test(
      `composite fields and hover-revealed actions answer on pointer-down at ${width} px in ${scheme}`,
      { annotation: { type: 'fixture', description: 'interaction-registry' } },
      async ({ page }) => {
        await page.setViewportSize({ width, height: 812 });
        await switchScheme(page, scheme);
        await expect(page.getByRole('button', { name: 'Passwort anzeigen' })).toBeEnabled();
        const breaches = await measureInteractions(
          page,
          { role: 'employee', id: 'composites', width, scheme },
          page.getByRole('region', { name: 'Zusammengesetzte Felder', exact: true }),
        );
        expect(breaches.filter((key) => key.startsWith('press|'))).toEqual([]);
      },
    );
  }
}

for (const width of [375, 1280]) {
  test(
    `metadata editing is discoverable without hover on a phone and reveals on desktop at ${width}`,
    { annotation: { type: 'fixture', description: 'interaction-registry' } },
    async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      await page.mouse.move(-1, -1);
      expect(await page.evaluate(() => matchMedia('(hover:hover) and (pointer:fine)').matches)).toBe(true);
      const edit = page.getByRole('button', { name: 'Bezeichnung bearbeiten', exact: true });
      await expect(edit).toHaveCSS('opacity', width === 375 ? '1' : '0');
      if (width === 1280) await edit.hover();
      await expect(edit).toHaveCSS('opacity', '1');
      await edit.click();
      await expect(
        page.getByRole('group', { name: 'Bezeichnung', exact: true }).getByRole('textbox'),
      ).toHaveValue('Heizungsanlage');
    },
  );
}

for (const width of [375, 1280]) {
  test(
    `list controls stay in task order with one visible create action at ${width} px`,
    { annotation: { type: 'fixture', description: 'interaction-registry' } },
    async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      const list = page.getByRole('region', { name: 'Anfragenliste' }).locator('[data-pattern="list-page"]');
      const action = list.getByRole('button', { name: 'Aufgabe anlegen' });
      await expect(action).toHaveCount(1);
      const header = list.locator('[data-pattern-region="header"]');
      await expect(header).toContainText('2 Aufgaben');
      const strip = list.getByRole('tablist', { name: 'Aufgabenstatus' });
      const first = strip.getByRole('tab', { name: /Offen/ });
      await expect(first).toBeEnabled();
      const bounds = await list.evaluate((root) => {
        function region(name: string) {
          const part = Array.from(root.querySelectorAll<HTMLElement>('[data-pattern-region]')).find(
            (el) => el.dataset.patternRegion === name && el.offsetWidth,
          );
          if (!part) throw new Error('Missing visible list region ' + name);
          return part.getBoundingClientRect();
        }
        const { top, bottom } = region('primary');
        const header = region('header');
        return {
          actionInHeader: top >= header.top && bottom <= header.bottom,
          actionBelowResults: top >= region('results').bottom,
          toolsAboveTabs: region('tools').bottom <= region('tabs').top,
          tabsBeforeTools: region('tabs').right <= region('tools').left,
        };
      });
      expect(bounds).toEqual({
        actionInHeader: width === 1280,
        actionBelowResults: width === 375,
        toolsAboveTabs: width === 375,
        tabsBeforeTools: width === 1280,
      });
      await first.focus();
      await first.press('ArrowRight');
      const next = strip.getByRole('tab', { name: /Erledigt/ });
      await expect(next).toBeFocused();
      await expect(next).toHaveAttribute('aria-selected', 'true');
      await expect(list.getByText('Noch keine erledigten Aufgaben')).toBeVisible();
      await expect(header).toContainText('0 Aufgaben');
      await expect(next).not.toHaveAttribute('aria-controls', /.+/);
      await next.press('ArrowLeft');
      await expect(list.getByRole('heading', { name: 'Heute' })).toBeVisible();
    },
  );
}

for (const width of [375, 1280, 1920]) {
  test(
    `record actions and sections stay in task order at ${width} px`,
    { annotation: { type: 'fixture', description: 'interaction-registry' } },
    async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      const record = page
        .getByRole('region', { name: 'Anfragedetails' })
        .locator('[data-pattern="record-page"]');
      const next = record.getByRole('button', { name: 'Rückruf erledigt' });
      await expect(next).toBeEnabled();
      const bounds = await record.evaluate((root) => {
        function region(name: string) {
          const part = root.querySelector('[data-pattern-region="' + name + '"]');
          if (!part) throw new Error('Missing record region ' + name);
          return part.getBoundingClientRect();
        }
        const main = region('main'),
          facts = region('facts'),
          side = region('side'),
          quick = region('quick'),
          next = region('next');
        return {
          factsLeft: facts.right <= main.left,
          sideRight: side.left >= main.right,
          quickAbove: quick.width > 0 && quick.bottom <= next.top,
          nextFirst: main.top === next.top,
          historyLast:
            (root.querySelector('[aria-label="Verlauf"]')?.getBoundingClientRect().top ?? 0) >=
            Math.max(main.bottom, facts.bottom),
          factsAfterWork: facts.top >= main.bottom,
        };
      });
      expect(bounds).toEqual({
        factsLeft: width !== 375,
        sideRight: width === 1920,
        quickAbove: width === 375,
        nextFirst: true,
        historyLast: true,
        factsAfterWork: width === 375,
      });
      if (width === 375) {
        const title = record.getByRole('heading', { level: 1 }).getByRole('button');
        await title.click();
        await expect(title).toHaveAttribute('aria-expanded', 'true');
        await title.click();
        await expect(title).toHaveAttribute('aria-expanded', 'false');
      }
      await next.click();
      await expect(record.getByText('Rückruf bestätigt')).toBeVisible();
      const shortTitle = record.getByRole('heading', { name: 'Rückruf', exact: true });
      await expect(shortTitle).toBeVisible();
      await expect(shortTitle.getByRole('button')).toHaveCount(0);
    },
  );
}
