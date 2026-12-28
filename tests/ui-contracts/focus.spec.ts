import { expect, test, type Locator, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';
import { switchScheme } from '../../lib/testing/scheme';

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-11T09:00:00Z'));
  await openContractFixture(page, 'focus', { stylesheet: true });
});

test('Tab reaches the first enabled radio when the selection is missing or disabled', async ({ page }) => {
  const form = page.getByRole('region', { name: 'Formularteile' });
  const empty = form.getByRole('radiogroup', { name: 'Ohne Auswahl' });
  const locked = form.getByRole('radiogroup', { name: 'Gesperrte Auswahl' });
  await expect(empty.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(locked.getByRole('radio', { checked: true })).toBeDisabled();
  await form.getByRole('textbox', { name: 'Hinweis' }).press('Tab');
  await expect(empty.getByRole('radio', { name: 'Mittel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(locked.getByRole('radio', { name: 'Mittel' })).toBeFocused();
});

function focusPaint(element: HTMLElement | SVGElement) {
  const style = getComputedStyle(element);
  const color = (token: string) => {
    const probe = document.createElement('span');
    probe.style.color = style.getPropertyValue(token);
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  };
  const ring = color('--ring');
  const refused = color('--destructive');
  return {
    visible: element.matches(':focus-visible'),
    opacity: Number(style.opacity),
    border: style.borderColor,
    outline: style.outlineStyle,
    outlineColor: style.outlineColor,
    shadow: style.boxShadow,
    ring,
    /** The edge of a field whose value was refused, and what it draws inside while it has the focus. */
    refused,
    refusedFrame: `${refused} 0px 0px 0px 1px inset, ${ring} 0px 0px 0px 3px inset`,
    /** What a focused field draws inside its frame, so that the frame reads 2 px wide. */
    frame: `${ring} 0px 0px 0px 1px inset`,
    width: element.getBoundingClientRect().width,
  };
}

/** Wait for the rendered state after Radix restoration, OTP activation or a transition. */
async function expectFocusPaint(target: Locator, expected: Partial<ReturnType<typeof focusPaint>>) {
  await expect.poll(() => target.evaluate(focusPaint)).toMatchObject(expected);
}

function keyboardIndicator(element: HTMLElement | SVGElement, bannerFill = false) {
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
  const background = color(
    bannerFill
      ? element.parentElement
        ? getComputedStyle(element.parentElement).backgroundColor
        : 'transparent'
      : style.getPropertyValue('--background'),
  );
  return {
    opacity: Number(style.opacity),
    style: style.outlineStyle,
    width: parseFloat(style.outlineWidth),
    contrast: (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05),
  };
}

for (const colorScheme of ['light', 'dark'] satisfies ('light' | 'dark')[]) {
  for (const width of [375, 1280]) {
    test.describe(`focus at ${width} in ${colorScheme}`, () => {
      test.beforeEach(async ({ page }) => {
        await switchScheme(page, colorScheme, { reducedMotion: 'reduce' });
        await page.setViewportSize({ width, height: 900 });
      });
      test('@ACCEPT e17-focus pointer surfaces and fields', async ({ page }, testInfo) => {
        const region = page.getByRole('region', { name: 'Fokusprüfung', includeHidden: true });
        for (const label of [
          'Fokusfeld',
          'Fokusnotiz',
          'Auftragskarte',
          'Auftragszeile',
          'Kontomenü öffnen',
        ]) {
          const target = region.getByLabel(label, { exact: true });
          const before = await target.evaluate(focusPaint);
          await target.click();
          // A text field matches :focus-visible after a click, so its own frame turns blue.
          // A surface shows nothing for a pointer.
          const after = await target.evaluate(focusPaint);
          const isField = label === 'Fokusfeld' || label === 'Fokusnotiz';
          expect(after.shadow, label).toBe(isField ? after.frame : before.shadow);
          expect(after.outline, label).toBe('none');
          if (label === 'Fokusfeld') {
            expect(after.width).toBe(before.width);
            expect(after.border).not.toBe(before.border);
            await testInfo.attach('input-focus', {
              body: await region.screenshot(),
              contentType: 'image/png',
            });
          }
          if (label === 'Kontomenü öffnen') {
            await page.keyboard.press('Escape');
            await expect(target).toBeFocused();
            // Use an actual Tab for the keyboard indicator; Escape restoration
            // can retain pointer modality in a browser's focus-visible heuristic.
            await page.keyboard.press('Shift+Tab');
            await page.keyboard.press('Tab');
            await expect(target).toBeFocused();
            await expectFocusPaint(target, { outline: 'solid', outlineColor: before.ring });
            await testInfo.attach('profile-focus', {
              body: await region.screenshot(),
              contentType: 'image/png',
            });
          }
        }
        const select = region.getByRole('combobox');
        await select.click();
        await page.keyboard.press('Escape');
        await expectFocusPaint(select, { outline: 'none' });
      });
      test('@ACCEPT e17-focus invalid and verification-code fields', async ({ page }) => {
        const region = page.getByRole('region', { name: 'Fokusprüfung', includeHidden: true });
        await region.getByRole('button', { name: 'Fehler markieren' }).click();
        const invalid = region.getByRole('textbox', { name: 'Fehlerfeld', exact: false });
        await expect(invalid).toHaveAttribute('aria-invalid', 'true');
        const invalidBefore = await invalid.evaluate(focusPaint);
        await page.keyboard.press('Tab');
        await expect(invalid).toBeFocused();
        const invalidKeyboard = await invalid.evaluate(focusPaint);
        expect(invalidBefore.border).toBe(invalidBefore.refused);
        expect(invalidKeyboard.border).toBe(invalidKeyboard.refused);
        expect(invalidKeyboard.shadow).toBe(invalidKeyboard.refusedFrame);
        await region.getByRole('button', { name: 'Fehler zeigen' }).click();
        await expect(invalid).toBeFocused();
        const invalidAfter = await invalid.evaluate(focusPaint);
        expect(invalidAfter.border).toBe(invalidAfter.refused);
        expect(invalidAfter.shadow).toBe(invalidAfter.refusedFrame);
        expect(invalidAfter.outline).toBe('none');
        await expect(region.getByText('Gib eine Bezeichnung ein.', { exact: true })).toBeVisible();

        const slot = region.locator('[data-code-character="first"]');
        const slotBefore = await slot.evaluate(focusPaint);
        await region.getByRole('textbox', { name: 'Bestätigungscode' }).click();
        await expect(slot).toHaveAttribute('data-active', 'true');
        await expectFocusPaint(slot, { border: slotBefore.ring });
        const slotAfter = await slot.evaluate(focusPaint);
        expect(slotAfter.border).not.toBe(slotBefore.border);
        expect(slotAfter.border).toBe(slotAfter.ring);
        expect(slotAfter.shadow).toBe(slotAfter.frame);
        expect(slotAfter.outline).toBe('none');
      });
      test('@ACCEPT e17-focus segmented field submit and calendar pointer', async ({ page }) => {
        const region = page.getByRole('region', { name: 'Fokusprüfung', includeHidden: true });
        for (const { label, submit } of [
          { label: 'Fehlerdatum', submit: 'Datum prüfen' },
          { label: 'Fehlerzeit', submit: 'Uhrzeit prüfen' },
        ]) {
          const field = region.getByRole('group', { name: label, exact: false });
          const before = await field.evaluate(focusPaint);
          await region.getByRole('button', { name: submit }).click();
          await expect(field).toBeFocused();
          expect(await field.evaluate((element) => element.matches(':focus-visible'))).toBe(false);
          const after = await field.evaluate(focusPaint);
          expect(before.border).toBe(before.refused);
          expect(after.border).toBe(after.refused);
          expect(after.shadow).toBe(after.refusedFrame);
          expect(after.outline).toBe('none');
        }
        await region.getByRole('button', { name: 'Kalender öffnen' }).click();
        const day = page.getByRole('button', { name: /15\. Dezember 2026/ });
        const before = await day.evaluate(focusPaint);
        await day.hover();
        await page.mouse.down();
        try {
          await expect(day).toBeFocused();
          expect(await day.evaluate((element) => element.matches(':focus-visible'))).toBe(false);
          const after = await day.evaluate(focusPaint);
          expect(after.shadow).toBe(before.shadow);
          expect(after.outline).toBe('none');
        } finally {
          await page.mouse.up();
        }
      });
      test('@ACCEPT e17-focus banner keyboard contrast', async ({ page }) => {
        const region = page.getByRole('region', { name: 'Fokusprüfung', includeHidden: true });
        for (const opener of ['Fehlerhinweis zeigen', 'Infohinweis zeigen']) {
          await region.getByRole('button', { name: opener }).click();
          const close = region.getByRole('button', { name: 'Hinweis schließen' });
          await close.focus();
          await page.keyboard.press('Shift+Tab');
          await page.keyboard.press('Tab');
          await expect(close).toBeFocused();
          await expectFocusPaint(close, { opacity: 1, outline: 'solid' });
          const indicator = await close.evaluate(keyboardIndicator, true);
          expect(indicator.opacity).toBe(1);
          expect(indicator.style).toBe('solid');
          expect(indicator.width).toBeGreaterThanOrEqual(2);
          expect(indicator.contrast).toBeGreaterThanOrEqual(3);
          await close.click();
        }
      });
      test('@ACCEPT e17-focus menu keyboard indicator', async ({ page }) => {
        const region = page.getByRole('region', { name: 'Fokusprüfung', includeHidden: true });
        const select = region.getByRole('combobox');
        await select.click();
        const option = page.getByRole('option', { name: 'Eins' });
        await option.hover();
        // Radix can move focus to an option that matches :focus-visible even
        // after a pointer open. The indicator must follow that state and keep its colour.
        const pointer = await option.evaluate(focusPaint);
        expect(pointer.outline).toBe(pointer.visible ? 'solid' : 'none');
        if (pointer.visible) expect(pointer.outlineColor).toBe(pointer.ring);
        await page.keyboard.press('Escape');
        await expect(select).toBeFocused();
        await page.keyboard.press('ArrowDown');
        await expect(option).toBeFocused();
        await expectFocusPaint(option, { outline: 'solid', outlineColor: pointer.ring });
        const after = await option.evaluate(focusPaint);
        expect(after.outline).toBe('solid');
        expect(after.outlineColor).toBe(after.ring);
      });
      for (const layout of ['Formular', 'Kompakt']) {
        test(`every refused field stays red at its edge and shows the focus inside it: ${layout}`, async ({
          page,
        }) => {
          const region = page.getByRole('region', { name: `Abgelehnte Felder ${layout}` });
          const frames = region.locator('.focus-field');
          await expect(frames).toHaveCount(9);
          await page.keyboard.press('Tab');
          const { refused, refusedFrame } = await region.evaluate(focusPaint);
          // One call for all fields: a call for each takes too long on a busy machine.
          const fields = await frames.evaluateAll(async (elements) => {
            const seen = [];
            for (const element of elements) {
              const rest = getComputedStyle(element).borderColor;
              const inside = element.querySelector<HTMLElement>('input, [tabindex="0"]');
              (inside ?? (element instanceof HTMLElement ? element : undefined))?.focus();
              for (let frame = 0; frame < 2; frame += 1) await new Promise(requestAnimationFrame);
              const { borderColor, boxShadow, outlineStyle } = getComputedStyle(element);
              const { top, bottom } = element.getBoundingClientRect();
              // Border and rings take 4 px. A marked segment or a hovered step button stays inside them.
              const gaps = [...element.querySelectorAll('[data-segment], button')].flatMap((part) => {
                const { backgroundClip, paddingTop, paddingBottom } = getComputedStyle(part);
                const inset = backgroundClip === 'content-box';
                const box = part.getBoundingClientRect();
                return [
                  box.top - top + (inset ? parseFloat(paddingTop) : 0),
                  bottom - box.bottom + (inset ? parseFloat(paddingBottom) : 0),
                ];
              });
              seen.push({
                rest,
                focused: borderColor,
                inside: boxShadow,
                outline: outlineStyle,
                gap: Math.min(4, ...gaps),
              });
            }
            return seen;
          });
          expect(fields).toEqual(
            fields.map(() => ({
              rest: refused,
              focused: refused,
              inside: refusedFrame,
              outline: 'none',
              gap: 4,
            })),
          );
        });
      }
      test('@ACCEPT e17-focus keyboard contrast', async ({ page }) => {
        const region = page.getByRole('region', { name: 'Fokusprüfung', includeHidden: true });
        await region.getByRole('button', { name: 'Fokus starten' }).click();
        await page.keyboard.press('Tab');
        await expect(region.getByLabel('Fokusfeld', { exact: true })).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        const button = region.getByRole('button', { name: 'Fokus starten' });
        await expect(button).toBeFocused();
        const indicator = await button.evaluate(keyboardIndicator);
        expect(indicator.style).toBe('solid');
        expect(indicator.width).toBeGreaterThanOrEqual(2);
        expect(indicator.contrast).toBeGreaterThanOrEqual(3);
      });
    });
  }
}

/** The server refuses the running save; resolves once handlers that wait for a frame have run too. */
const refuseSave = (page: Page) =>
  page.evaluate(async () => {
    window.uiContractRefuseSave?.();
    for (let frame = 0; frame < 3; frame += 1) await new Promise(requestAnimationFrame);
  });

for (const { opener, name, action } of [
  { opener: 'Dialog öffnen', name: 'Gerät ändern', action: 'Speichern' },
  { opener: 'Bestätigung öffnen', name: 'Gerät löschen?', action: 'Löschen' },
]) {
  test(`${name} refused by keyboard gives the focus and its ring back to „${action}“`, async ({ page }) => {
    await page.getByRole('button', { name: opener, exact: true }).click();
    const layer = page.getByLabel(name, { exact: true });
    const button = layer.getByRole('button', { name: action });
    await button.press('Enter');
    // The disabled button lost the focus to the layer's frame.
    await expect(layer).toBeFocused();
    await refuseSave(page);
    await expect(layer.getByText('Die Änderung konnte nicht gespeichert werden.')).toBeVisible();
    await expect(button).toBeFocused();
    await expectFocusPaint(button, { visible: true, outline: 'solid' });
    await expectFocusPaint(layer, { visible: false, outline: 'none' });
  });

  test(`${name} refused by mouse shows no ring`, async ({ page }) => {
    await page.getByRole('button', { name: opener, exact: true }).click();
    const layer = page.getByLabel(name, { exact: true });
    const button = layer.getByRole('button', { name: action });
    await button.click();
    await expect(layer).toBeFocused();
    await refuseSave(page);
    await expect(button).toBeFocused();
    await expectFocusPaint(button, { visible: false, outline: 'none' });
    await expectFocusPaint(layer, { visible: false, outline: 'none' });
  });
}

test('a save sent with Enter and refused gives the focus back to its field', async ({ page }) => {
  await page.getByRole('button', { name: 'Dialog öffnen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Gerät ändern' });
  const field = dialog.getByRole('textbox', { name: 'Bezeichnung' });
  await field.press('Enter');
  await expect(dialog).toBeFocused();
  await refuseSave(page);
  await expect(field).toBeFocused();
});

for (const opener of ['Dialog mit Feldfehler öffnen', 'Dialog mit spätem Feldfehler öffnen']) {
  test(`${opener}: a handler that focuses the refused field keeps it`, async ({ page }) => {
    await page.getByRole('button', { name: opener, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Gerät ändern' });
    await dialog.getByRole('button', { name: 'Speichern' }).press('Enter');
    await expect(dialog).toBeFocused();
    await refuseSave(page);
    await expect(dialog.getByRole('textbox', { name: 'Bezeichnung' })).toBeFocused();
  });
}

test('a refused save leaves the focus where the person moved it meanwhile', async ({ page }) => {
  await page.getByRole('button', { name: 'Dialog öffnen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Gerät ändern' });
  await dialog.getByRole('button', { name: 'Speichern' }).press('Enter');
  await expect(dialog).toBeFocused();
  await page.keyboard.press('Tab');
  const note = dialog.getByRole('textbox', { name: 'Notiz' });
  await expect(note).toBeFocused();
  await refuseSave(page);
  await expect(dialog.getByText('Die Änderung konnte nicht gespeichert werden.')).toBeVisible();
  await expect(note).toBeFocused();
});

for (const { name, role } of [
  { name: 'Speichern', role: 'button' },
  { name: 'Bezeichnung', role: 'textbox' },
] as const) {
  test(`a second Enter after „${name}“ does not confirm the warning that came back`, async ({ page }) => {
    await page.getByRole('button', { name: 'Dialog mit Warnung öffnen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Gerät ändern' });
    const field = dialog.getByRole('textbox', { name: 'Bezeichnung' });
    // The changed name takes the warning back, so the button is called „Speichern“ again before the next save.
    for (const value of ['Pumpe', 'Pumpe 2']) {
      await field.fill(value);
      await dialog.getByRole(role, { name, exact: true }).press('Enter');
      await expect(dialog).toBeFocused();
      await refuseSave(page);
      await expect(dialog.getByRole('button', { name: 'Trotzdem speichern' })).toBeEnabled();
      await expect(dialog).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(dialog).not.toHaveAttribute('aria-busy');
    }
  });
}
