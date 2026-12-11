import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test.beforeEach(async ({ page }) => {
  await openContractFixture(page, 'focus', { stylesheet: true });
});

function focusPaint(element: HTMLElement | SVGElement) {
  const style = getComputedStyle(element);
  const probe = document.createElement('span');
  probe.style.color = style.getPropertyValue('--focus-indicator');
  document.body.append(probe);
  const neutral = getComputedStyle(probe).color;
  probe.remove();
  return {
    border: style.borderColor,
    outline: style.outlineStyle,
    outlineColor: style.outlineColor,
    shadow: style.boxShadow,
    neutral,
    width: element.getBoundingClientRect().width,
  };
}

for (const colorScheme of ['light', 'dark'] satisfies ('light' | 'dark')[]) {
  for (const width of [375, 1280]) {
    test.describe(`focus at ${width} in ${colorScheme}`, () => {
      test.beforeEach(async ({ page }) => {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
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
          // A text field may match :focus-visible after a click. Its border is
          // deliberately quiet, while a pointer-focused surface has no outline.
          const after = await target.evaluate(focusPaint);
          expect(after.shadow, label).toBe(before.shadow);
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
            // Returning focus from a menu must use the neutral surface indicator.
            const profile = await target.evaluate(focusPaint);
            expect(profile.outlineColor).toBe(profile.neutral);
            await testInfo.attach('profile-focus', {
              body: await region.screenshot(),
              contentType: 'image/png',
            });
          }
        }
        const select = region.getByRole('combobox');
        const selectShadow = await select.evaluate((element) => getComputedStyle(element).boxShadow);
        await select.click();
        await page.keyboard.press('Escape');
        expect(await select.evaluate((element) => getComputedStyle(element).boxShadow)).toBe(selectShadow);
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
        expect(invalidKeyboard.border).not.toBe(invalidBefore.border);
        expect(invalidKeyboard.border).toBe(invalidKeyboard.neutral);
        await region.getByRole('button', { name: 'Fehler zeigen' }).click();
        await expect(invalid).toBeFocused();
        const invalidAfter = await invalid.evaluate(focusPaint);
        expect(invalidAfter.border).not.toBe(invalidBefore.border);
        expect(invalidAfter.border).toBe(invalidAfter.neutral);
        expect(invalidAfter.shadow).toBe(invalidBefore.shadow);
        expect(invalidAfter.outline).toBe('none');
        await expect(region.getByRole('alert')).toHaveText('Gib eine Bezeichnung ein.');

        const slot = region.locator('[data-code-character="first"]');
        const slotBefore = await slot.evaluate(focusPaint);
        await region.getByRole('textbox', { name: 'Bestätigungscode' }).click();
        const slotAfter = await slot.evaluate(focusPaint);
        expect(slotAfter.border).not.toBe(slotBefore.border);
        expect(slotAfter.border).toBe(slotAfter.neutral);
        expect(slotAfter.shadow).toBe(slotBefore.shadow);
        expect(slotAfter.outline).toBe('none');
      });
      test('@ACCEPT e17-focus keyboard contrast', async ({ page }) => {
        const region = page.getByRole('region', { name: 'Fokusprüfung', includeHidden: true });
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
    });
  }
}
