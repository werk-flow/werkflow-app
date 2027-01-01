import { expect, test, type Page, type Route } from '@playwright/test';
import { textInDom } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The logo row and the Musterangebot belong to the organization shown
// (werk-flow/werkflow-planning#378). A removal names the file the row showed,
// so the server refuses it once someone else changed that file. The other
// organization's sample never shows the one before, even when neither profile
// was saved.

/** Answers the first sample render at once and holds every later one; returns the held routes. */
async function answerSamples(page: Page): Promise<Route[]> {
  const held: Route[] = [];
  let renders = 0;
  await page.route('http://localhost/api/musterangebot', async (route) => {
    renders += 1;
    if (renders === 1) await route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n' });
    else held.push(route);
  });
  return held;
}

async function removeLogoThenSwitch(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Entfernen' }).click();
  await expectHeldWrite(page, 'remove-company-file');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
    organizationId: 'contract-organization-a',
    kind: 'logo',
    expectedStoragePath: 'contract-organization-a/briefpapier/contract-logo/logo',
    expectedFollowingStoragePath: null,
    attemptKey: expect.any(String),
  });
  await page.getByRole('button', { name: 'Organisation wechseln' }).click();
  // The other organization has no logo to remove.
  await expect(page.getByRole('button', { name: 'Entfernen' })).toHaveCount(0);
}

/**
 * The other organization gets a logo after the late answer. Once its row shows,
 * anything that answer set has rendered too.
 */
async function showLaterRender(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Anderes Logo' }).click();
  await expect(page.getByRole('button', { name: 'Entfernen' })).toBeVisible();
}

test('a refused removal answered after a switch shows no error on the other organization', async ({
  page,
}) => {
  await answerSamples(page);
  await openContractFixture(page, 'company-letterhead');
  await removeLogoThenSwitch(page);
  await answerHeldWrite(page, 'file_changed');
  await showLaterRender(page);
  // The whole page: a banner stands outside `main`, and may carry the general reason.
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(textInDom(page, 'Jemand hat die Datei inzwischen geändert')).toHaveCount(0);
});

test('a removal accepted after a switch shows no success on the other organization', async ({ page }) => {
  // A paused clock keeps any banner from dismissing itself before the check.
  await page.clock.install({ time: new Date('2026-11-13T09:00:00Z') });
  await answerSamples(page);
  await openContractFixture(page, 'company-letterhead');
  await page.clock.pauseAt(new Date('2026-11-13T09:01:00Z'));
  await removeLogoThenSwitch(page);
  await answerHeldWrite(page, null);
  await showLaterRender(page);
  await expect(page.getByRole('alert').filter({ hasText: 'Logo wurde entfernt.' })).toHaveCount(0);
});

test('the other organization renders its own sample instead of showing the one before', async ({ page }) => {
  const held = await answerSamples(page);
  await openContractFixture(page, 'company-letterhead');
  await expect(page.getByRole('main').getByText('Musterangebot.pdf')).toBeVisible();

  await page.getByRole('button', { name: 'Organisation wechseln' }).click();
  await expect(page.getByRole('main').getByText('Musterangebot wird erstellt.')).toBeAttached();
  await expect(page.getByRole('main').getByText('Musterangebot.pdf')).toHaveCount(0);
  await expect.poll(() => held.length).toBe(1);
  await held[0]?.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n' });
  await expect(page.getByRole('main').getByText('Musterangebot.pdf')).toBeVisible();
});

test('a removal repeated for the same logo reuses its attempt key, and another logo takes a new one', async ({
  page,
}) => {
  await answerSamples(page);
  await openContractFixture(page, 'company-letterhead');
  const remove = page.getByRole('button', { name: 'Entfernen' });
  const answerNext = async (count: number, refusal: string | null) => {
    await expect
      .poll(() =>
        page.evaluate(
          (expected) =>
            window.uiContractWrites.calls.length === expected && window.uiContractWrites.answer !== null,
          count,
        ),
      )
      .toBe(true);
    await answerHeldWrite(page, refusal);
  };
  // A lost answer looks like a failed removal: the same logo again is the same attempt.
  await remove.click();
  await answerNext(1, 'remove_failed');
  await remove.click();
  await answerNext(2, 'remove_failed');
  // Another session put a new logo in its place: removing that one must not replay the first removal.
  await page.getByRole('button', { name: 'Anderes Logo' }).click();
  await remove.click();
  await answerNext(3, null);
  const sent = await page.evaluate(() =>
    window.uiContractWrites.calls.map((call) =>
      typeof call.input === 'object' &&
      call.input !== null &&
      'attemptKey' in call.input &&
      'expectedStoragePath' in call.input
        ? { key: String(call.input.attemptKey), file: String(call.input.expectedStoragePath) }
        : null,
    ),
  );
  expect(sent[0]?.key).toEqual(expect.any(String));
  expect(sent[1]).toEqual(sent[0]);
  expect(sent[2]?.file).toBe('contract-organization-a/briefpapier/contract-other-logo/logo');
  expect(sent[2]?.key).not.toBe(sent[0]?.key);
});

type Dropped = { name: string; type: string; bytes?: number };

/** Drops files on the slot with this label. Returns whether the page took them from the browser. */
async function dropOn(page: Page, label: string, files: Dropped[]): Promise<boolean> {
  return page
    .getByRole('main')
    .getByText(label, { exact: true })
    .evaluate((slot, dropped) => {
      const dataTransfer = new DataTransfer();
      for (const { name, type, bytes = 8 } of dropped)
        dataTransfer.items.add(new File([new Uint8Array(bytes)], name, { type }));
      const drop = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer });
      return !slot.dispatchEvent(drop);
    }, files);
}

const FIRST_PAGE = 'Briefpapier erste Seite';
const PAPER = { name: 'briefpapier.pdf', type: 'application/pdf' };

async function dropFirstPageUntilFinalize(page: Page) {
  await answerSamples(page);
  const puts: Array<string | undefined> = [];
  await page.route('http://localhost/upload', async (route) => {
    puts.push(route.request().headers()['content-type']);
    await route.fulfill({ status: 200 });
  });
  await openContractFixture(page, 'company-letterhead', { stylesheet: true });
  expect(await dropOn(page, FIRST_PAGE, [PAPER])).toBe(true);
  await expectHeldWrite(page, 'company-file-ticket');
  await answerHeldWrite(page, null);
  await expectHeldWrite(page, 'company-file-ticket', 'company-file-finalize');
  expect(puts).toEqual(['application/pdf']);
  expect(await page.evaluate(() => window.uiContractWrites.calls[1]?.input)).toEqual({
    organizationId: 'contract-organization-a',
    kind: 'stationery_first',
    fileId: 'contract-file',
    expectedStoragePath: null,
  });
}

test('one file dropped on an empty slot uploads at once, straight to storage', async ({ page }) => {
  await dropFirstPageUntilFinalize(page);
  await answerHeldWrite(page, null);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Briefpapier erste Seite wurde gespeichert.' }),
  ).toBeVisible();
});

test('a refused upload stays in its slot when finalization answers while away', async ({ page }) => {
  await dropFirstPageUntilFinalize(page);
  const navigate = page.getByRole('button', { name: 'Seite wechseln' });
  await navigate.click();
  await expect(page.getByRole('main')).toBeHidden();
  await answerHeldWrite(page, 'file_unreadable');
  await navigate.click();
  const upload = page.getByRole('main').getByRole('button', { name: `${FIRST_PAGE} Hochladen` });
  await expect(upload).toBeEnabled();
  await expect(upload).toHaveAccessibleDescription(/Die Datei lässt sich nicht lesen\./);
});

test('several files, a wrong type and a file over the limit are refused in the slot before anything is sent', async ({
  page,
}) => {
  await answerSamples(page);
  await openContractFixture(page, 'company-letterhead');
  const answer = page.getByRole('main').getByRole('alert');
  await dropOn(page, FIRST_PAGE, [PAPER, PAPER]);
  await expect(answer).toHaveText('Bitte wähle nur eine Datei aus.');
  await dropOn(page, FIRST_PAGE, [{ name: 'briefpapier.docx', type: 'application/msword' }]);
  await expect(answer).toHaveText('Diese Datei passt nicht. Erlaubt sind die genannten Dateitypen.');
  await dropOn(page, FIRST_PAGE, [{ ...PAPER, bytes: 5 * 1024 * 1024 + 1 }]);
  await expect(answer).toHaveText('Die Datei ist zu groß.');
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
});

test('a stored file and a slot that waits for the first page take no dropped file, and neither lets the browser open it', async ({
  page,
}) => {
  await answerSamples(page);
  await openContractFixture(page, 'company-letterhead');
  expect(await dropOn(page, 'Logo', [{ name: 'logo.png', type: 'image/png' }])).toBe(true);
  expect(await dropOn(page, 'Briefpapier Folgeseiten', [PAPER])).toBe(true);
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
  // Only the empty slot that can take a file shows where to drop it.
  await expect(page.getByRole('main').locator('[data-slot="file-drop-target"]')).toHaveCount(1);
});

test('an empty slot has one control: the drop area on a wide screen, the button on a phone', async ({
  page,
}) => {
  await answerSamples(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openContractFixture(page, 'company-letterhead', { stylesheet: true });
  const main = page.getByRole('main');
  const area = main.locator('[data-slot="file-drop-target"]');
  const upload = main.getByRole('button', { name: `${FIRST_PAGE} Hochladen` });
  await expect(upload).toHaveCount(1);
  await expect(upload).toHaveAttribute('data-slot', 'file-drop-target');
  await expect(upload).toHaveAccessibleName(`${FIRST_PAGE} Hochladen Datei hierher ziehen oder auswählen`);
  // The keyboard reaches it after the stored logo's two buttons.
  await main.getByRole('button', { name: 'Entfernen' }).focus();
  await page.keyboard.press('Tab');
  await expect(upload).toBeFocused();
  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await chooser).setFiles({ name: 'papier.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await expect(upload).toHaveAccessibleDescription(/Diese Datei passt nicht\./);
  await dropOn(page, FIRST_PAGE, [PAPER]);
  await expectHeldWrite(page, 'company-file-ticket');
  // The slot's name says „wird gespeichert“ meanwhile, so the area itself is asked.
  await expect(area).toBeDisabled();
  await answerHeldWrite(page, 'request_failed');
  await expect(upload).toBeEnabled();

  await page.setViewportSize({ width: 375, height: 800 });
  await expect(area).toBeHidden();
  await expect(upload).toHaveCount(1);
  await expect(upload).toHaveAccessibleName(`${FIRST_PAGE} Hochladen`);
});

test('a sample that failed keeps its own retry and the sample invoice', async ({ page }) => {
  let fail = true;
  await page.route('http://localhost/api/musterangebot', (route) =>
    fail
      ? route.fulfill({ status: 500 })
      : route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n' }),
  );
  await openContractFixture(page, 'company-letterhead');
  const main = page.getByRole('main');
  await expect(main.getByRole('alert')).toContainText('Das Musterangebot konnte nicht erstellt werden');
  await expect(main.getByRole('link', { name: 'Muster-E-Rechnung (ZUGFeRD-PDF)' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Angaben speichern' })).toBeEnabled();
  fail = false;
  await main.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(main.getByRole('link', { name: 'Herunterladen' })).toHaveAttribute(
    'download',
    'Musterangebot.pdf',
  );
});
