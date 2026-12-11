import { expect, test } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { expectDialogFits } from '../audit/support/layout-measure';

test.beforeEach(async ({ page }) => {
  assertWorkspaceTestLock();
  const bundle = process.env.WERKFLOW_UI_CONTRACT_BUNDLE;
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!bundle || !css) throw new Error('Run the styled contracts through test:ui.');
  await page.route('http://localhost/ui-contracts', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto('http://localhost/ui-contracts');
  await page.addStyleTag({ path: css });
  await page.evaluate(() => {
    window.uiContractFixture = 'presentation';
  });
  await page.addScriptTag({ path: bundle });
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
    const messageBox = await message.boundingBox();
    const actionBox = await banner.getByRole('button', { name: 'Für offline neu laden' }).boundingBox();
    const closeBox = await banner.getByRole('button', { name: 'Hinweis schließen' }).boundingBox();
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

for (const colorScheme of ['light', 'dark'] satisfies ('light' | 'dark')[]) {
  for (const width of [375, 1280]) {
    test(`@ACCEPT e17-focus pointer and keyboard focus at ${width} in ${colorScheme}`, async ({
      page,
    }, testInfo) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 900 });
      const region = page.getByRole('region', { name: 'Fokusprüfung', includeHidden: true });
      const paint = (element: HTMLElement | SVGElement) => {
        const style = getComputedStyle(element);
        return { border: style.borderColor, outline: style.outlineStyle, shadow: style.boxShadow };
      };
      for (const label of ['Fokusfeld', 'Fokusnotiz', 'Auftragskarte', 'Auftragszeile', 'Kontomenü öffnen']) {
        const target = region.getByLabel(label, { exact: true });
        const before = await target.evaluate(paint);
        await target.click();
        // A text field may match :focus-visible after a click. Its border is
        // deliberately quiet, while a pointer-focused surface has no outline.
        const after = await target.evaluate(paint);
        expect(after.shadow, label).toBe(before.shadow);
        expect(after.outline, label).toBe('none');
        if (label === 'Fokusfeld') {
          expect(after.border).not.toBe(before.border);
          await testInfo.attach('input-focus', { body: await region.screenshot(), contentType: 'image/png' });
        }
        if (label === 'Kontomenü öffnen') {
          await page.keyboard.press('Escape');
          // Returning focus from a menu must use the neutral surface indicator.
          const profile = await target.evaluate((element) => {
            const probe = document.createElement('span');
            probe.style.color = 'var(--focus-indicator)';
            element.append(probe);
            const neutral = getComputedStyle(probe).color;
            probe.remove();
            return { color: getComputedStyle(element).outlineColor, neutral };
          });
          expect(profile.color).toBe(profile.neutral);
          await testInfo.attach('profile-focus', {
            body: await region.screenshot(),
            contentType: 'image/png',
          });
        }
      }
      const invalid = region.getByRole('textbox', { name: 'Fehlerfeld', exact: false });
      const invalidShadow = await invalid.evaluate((element) => getComputedStyle(element).boxShadow);
      await region.getByRole('button', { name: 'Fehler zeigen' }).click();
      await expect(invalid).toBeFocused();
      expect(await invalid.evaluate((element) => getComputedStyle(element).boxShadow)).toBe(invalidShadow);
      expect(await invalid.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('none');
      const select = region.getByRole('combobox');
      const selectShadow = await select.evaluate((element) => getComputedStyle(element).boxShadow);
      await select.click();
      await page.keyboard.press('Escape');
      expect(await select.evaluate((element) => getComputedStyle(element).boxShadow)).toBe(selectShadow);

      await region.getByRole('button', { name: 'Fokus starten' }).click();
      await page.keyboard.press('Tab');
      await expect(region.getByLabel('Fokusfeld', { exact: true })).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      const button = region.getByRole('button', { name: 'Fokus starten' });
      await expect(button).toBeFocused();
      const indicator = await button.evaluate((element) => {
        const style = getComputedStyle(element);
        const color = (value: string) => {
          const probe = document.createElement('span');
          probe.style.color = value;
          element.append(probe);
          const rgb = getComputedStyle(probe)
            .color.match(/[\d.]+/g)
            ?.map(Number);
          probe.remove();
          if (!rgb || rgb.length < 3) throw new Error('Unresolved focus color');
          const [red = 0, green = 0, blue = 0] = rgb.map((channel) => {
            const srgb = channel / 255;
            return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
          });
          return red * 0.2126 + green * 0.7152 + blue * 0.0722;
        };
        const foreground = color(style.outlineColor);
        const background = color(style.getPropertyValue('--background'));
        return {
          style: style.outlineStyle,
          width: parseFloat(style.outlineWidth),
          contrast: (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05),
        };
      });
      expect(indicator.style).toBe('solid');
      expect(indicator.width).toBeGreaterThanOrEqual(2);
      expect(indicator.contrast).toBeGreaterThanOrEqual(3);
    });
  }
}
