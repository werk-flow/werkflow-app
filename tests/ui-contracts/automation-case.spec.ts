import { discardDialogEdits } from './dialog-actions';
import { expect, test, type Page } from '@playwright/test';
import { z } from '../../lib/zod';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { textInDom, visibleText } from '../golden/support/steps/shared';

// One customer's case (docs/features/automations.md): before it is sent only its stage, then what the customer wrote
// beside the photos, with the next step and the deletion.

type Read =
  | 'open'
  | 'due'
  | 'expired'
  | 'sent'
  | 'edited-concern'
  | 'noted-concern'
  | 'no-concern'
  | 'sent-without-address'
  | 'checked'
  | 'asked'
  | 'asked-due'
  | 'asked-by-another'
  | 'answered'
  | 'replaced'
  | 'converted'
  | 'failed'
  | 'failed-first';

async function open(page: Page, read: Read, width = 1280): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await openContractFixture(page, 'automation-case', { stylesheet: true });
  await show(page, read);
}
const show = (page: Page, read: Read) =>
  page.evaluate((detail) => window.dispatchEvent(new CustomEvent('contract-case-read', { detail })), read);
async function openDeletion(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Weitere Aktionen', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Löschen', exact: true }).click();
}

const pressed = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const sectionTitles = (page: Page) =>
  page.getByRole('main').getByRole('heading', { level: 2 }).filter({ visible: true }).allTextContents();
const wantedField = (page: Page) => page.getByRole('textbox', { name: 'Was fehlt noch?' });
const attemptOf = (write: unknown): string =>
  z.object({ request: z.object({ attemptKey: z.string() }) }).parse(write).request.attemptKey;
const writes = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.map(({ input }) => input));

test('an unsent case shows its stage and offers the one link that fits', async ({ page }) => {
  await open(page, 'open');
  await expect(visibleText(page, '2 Fotos sind angekommen.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Neuer Link', exact: true })).toBeVisible();
  await expect(page.getByRole('img')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Umwandeln' })).toHaveCount(0);
  await expect(textInDom(page, 'Als PDF')).toHaveCount(0);
  await page.getByRole('button', { name: 'Weitere Aktionen', exact: true }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Löschen']);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem')).toHaveCount(0);

  await show(page, 'expired');
  await expect(visibleText(page, 'Der Link ist abgelaufen. Ein Foto ist angekommen.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Neuer Link', exact: true })).toBeVisible();

  await show(page, 'due');
  await page.getByRole('button', { name: 'Erinnern', exact: true }).click();
  await expectHeldWrite(page, 'further-link');
  await answerHeldWrite(page, null);
  const dialog = page.getByRole('dialog', { name: 'Link für Erika Beispiel', exact: true });
  await expect(dialog.getByRole('link', { name: 'WhatsApp', exact: true })).toBeVisible();
});

for (const width of [375, 1280])
  test(`a sent case shows the customer's words as text and its photos at ${width}px`, async ({ page }) => {
    await open(page, 'sent', width);
    await expect(visibleText(page, 'Bitte <b>schnell</b>: https://boese.example.test/klick')).toBeVisible();
    await expect(page.getByRole('link', { name: /boese/ })).toHaveCount(0);
    await expect(visibleText(page, 'Ohne Foto: Anzeige oder nasse Stelle.')).toBeVisible();
    await expect(textInDom(page, 'Musterweg 5, 12345 Musterstadt').filter({ visible: true })).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'ANF-2026-0007' })).toHaveAttribute(
      'href',
      '/anfragen/12790000-0000-4000-8000-000000000010',
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const route = page.getByRole('link', { name: 'Route zu Musterweg 5, 12345 Musterstadt öffnen' });
    if (width === 375) {
      const call = page.getByRole('link', { name: 'Erika Beispiel anrufen' });
      await expect(call).toHaveAttribute('href', 'tel:01705550109');
      await expect(route).toHaveAttribute('href', 'geo:0,0?q=Musterweg%205%2C%2012345%20Musterstadt');
      await expect(call).toBeInViewport({ ratio: 1 });
      await expect(route).toBeInViewport({ ratio: 1 });
      for (const action of ['Umwandeln', 'Noch etwas anfordern', 'Ohne Auftrag schließen'])
        await expect(pressed(page, action)).toBeInViewport({ ratio: 1 });
      const [phoneBox, routeBox] = await Promise.all([call.boundingBox(), route.boundingBox()]);
      if (!phoneBox || !routeBox) throw new Error('Both contact actions must be visible');
      expect(routeBox.y).toBe(phoneBox.y);
      expect(routeBox.x).toBeGreaterThanOrEqual(phoneBox.x + phoneBox.width);
    } else await expect(route).toBeHidden();

    const photo = page.getByRole('button', { name: 'Ganzes Gerät groß ansehen', exact: true });
    await photo.click();
    const viewer = page.getByRole('dialog', { name: 'Ganzes Gerät', exact: true });
    await expect(viewer.getByRole('img', { name: 'Ganzes Gerät' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    await expect(photo).toBeFocused();
  });

for (const width of [375, 1280])
  test(`each question is a label with its answer, and an edited description stays one text at ${width}px`, async ({
    page,
  }) => {
    const concern = page.getByRole('region', { name: 'Anliegen', exact: true });
    const pairs = concern.getByRole('group');
    await open(page, 'sent', width);
    await expect(pairs).toHaveCount(3);
    const pair = concern.getByRole('group', { name: 'Was geht nicht?', exact: true });
    const [question, value] = [pair.getByText('Was geht nicht?'), pair.getByText('Die Heizung')];
    const [asked, given] = [await question.boundingBox(), await value.boundingBox()];
    if (!asked || !given) throw new Error('The question and its answer must be visible');
    expect(given.y).toBeGreaterThanOrEqual(asked.y + asked.height);
    await expect(concern.getByText('klick')).toHaveText(
      'Bitte <b>schnell</b>: https://boese.example.test/klick',
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    await show(page, 'noted-concern');
    await expect(pairs).toHaveCount(3);
    await expect(concern).toContainText(/Weiß ich nicht\s*Rückruf ab 14 Uhr\.$/);
    await expect(concern).not.toContainText('nichts dazu geschrieben');

    await show(page, 'edited-concern');
    await expect(pairs).toHaveCount(0);
    await expect(concern.getByText('Was geht nicht?')).toHaveText('Was geht nicht? Alles\nSeit heute');

    await show(page, 'no-concern');
    await expect(concern).toContainText('Der Kunde hat nichts dazu geschrieben.');
  });

for (const width of [375, 1280])
  test(`photo values stay plain text inside their own tile at ${width}px`, async ({ page }) => {
    await open(page, 'checked', width);
    const photos = page.getByRole('region', { name: 'Fotos', exact: true });
    await expect(
      photos.getByText('Die Hinweise und Angaben unter den Fotos kommen von der KI und können falsch sein.'),
    ).toBeVisible();
    const tile = (name: string) =>
      photos.getByRole('listitem').filter({ has: page.getByRole('img', { name }) });
    const plate = tile('Typenschild');
    await expect(plate.locator('dt')).toHaveText(['Hersteller', 'Modell', 'Baujahr']);
    await expect(plate.locator('dd')).toHaveText([
      '<b>https://beispiel.test</b>',
      'MW320PlusX'.repeat(6),
      '2019',
    ]);
    await expect(photos.getByRole('link')).toHaveCount(0);
    const display = tile('Anzeige oder nasse Stelle');
    await expect(display.locator('dt')).toHaveText('Angezeigter Code');
    await expect(display.locator('dd')).toHaveText('F.28');
    if (width === 375)
      expect(await plate.evaluate((node) => node.getBoundingClientRect().top)).toBe(
        await display.evaluate((node) => node.getBoundingClientRect().top),
      );
    for (const photo of [plate, display]) {
      await expect(photo.locator('dl')).toBeVisible();
      expect(await photo.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });

test('a photo that fails full screen closes the viewer, and its tile holds the focus and the next try', async ({
  page,
}) => {
  await open(page, 'sent');
  // The other photo fails at once; its own next try leaves one retry on the page.
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Typenschild groß ansehen', exact: true })).toBeVisible();

  const photo = page.getByRole('button', { name: 'Ganzes Gerät groß ansehen', exact: true });
  await photo.click();
  const viewer = page.getByRole('dialog', { name: 'Ganzes Gerät', exact: true });
  // What the browser reports when it no longer holds the picture and the signed address has ended.
  await viewer.getByRole('img', { name: 'Ganzes Gerät' }).dispatchEvent('error');
  await expect(viewer).toHaveCount(0);
  const retry = page.getByRole('button', { name: 'Erneut versuchen', exact: true });
  await expect(retry).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(photo.getByRole('img', { name: 'Ganzes Gerät' })).toBeVisible();
  await expect(retry).toHaveCount(0);
});

test('a photo the office replaced leaves the page with the next refresh, whatever address it showed', async ({
  page,
}) => {
  await open(page, 'sent');
  await expect(page.getByRole('button', { name: 'Ganzes Gerät groß ansehen', exact: true })).toBeVisible();
  await show(page, 'replaced');
  await expect(textInDom(page, 'Dieses Foto wurde ersetzt.')).toHaveCount(2);
  await expect(page.getByRole('img')).toHaveCount(0);
});

test('a case that became work names it, says why it stays, and links no number nobody can be reached at', async ({
  page,
}) => {
  await open(page, 'converted');
  await expect(visibleText(page, 'Diese Anfrage wurde umgewandelt')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Auftrag A-2026-0031', exact: true })).toBeVisible();
  await expect(
    visibleText(page, 'Löschen geht nicht mehr, weil daraus schon Arbeit entstanden ist.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Weitere Aktionen', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: '0', exact: true })).toHaveCount(0);
  // The phone's own actions: the way there without a number to call.
  await page.setViewportSize({ width: 375, height: 900 });
  await expect(
    page.getByRole('link', { name: 'Route zu Musterweg 5, 12345 Musterstadt öffnen' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Erika Beispiel anrufen' })).toHaveCount(0);
});

test('the phone offers no route for a case without an address', async ({ page }) => {
  const route = page.getByRole('link', { name: /^Route zu / });
  await open(page, 'open', 375);
  await expect(route).toHaveCount(0);
  await show(page, 'sent');
  await expect(route).toHaveCount(1);
  await show(page, 'sent-without-address');
  await expect(route).toHaveCount(0);
});

test('a case that was sent while the office confirms stays, and the page then shows what came', async ({
  page,
}) => {
  await open(page, 'open');
  await openDeletion(page);
  const confirmation = page.getByRole('alertdialog', { name: 'Link für „Erika Beispiel“ löschen?' });
  // A refresh that was under way brings what the customer sent; the confirmation still deletes only the link.
  await show(page, 'sent');
  await expect(textInDom(page, 'Ohne Foto: Anzeige oder nasse Stelle.')).toHaveCount(1);
  await expect(confirmation).toContainText('und die Fotos werden mitgelöscht');
  await confirmation.getByRole('button', { name: 'Endgültig löschen', exact: true }).click();
  await expectHeldWrite(page, 'delete');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    withRequest: false,
  });
  await answerHeldWrite(page, 'photo_case_has_request');
  await expect(confirmation.getByRole('alert')).toContainText('inzwischen alles abgeschickt');
  await confirmation.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await openDeletion(page);
  await expect(
    page.getByRole('alertdialog', { name: 'Anfrage von „Erika Beispiel“ löschen?' }),
  ).toContainText('Die Angaben und Fotos werden mitgelöscht. Das lässt sich nicht rückgängig machen.');
});

test('a failed refresh keeps the case and holds its actions; a failed first read can be tried again', async ({
  page,
}) => {
  await open(page, 'sent');
  await show(page, 'failed');
  await expect(visibleText(page, 'Diese Angaben konnten nicht aktualisiert werden')).toBeVisible();
  await expect(visibleText(page, 'Ohne Foto: Anzeige oder nasse Stelle.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Umwandeln', exact: true })).toBeDisabled();
  const notice = page.getByRole('status').filter({ hasText: 'nicht aktualisiert' });
  await notice.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Umwandeln', exact: true })).toBeEnabled();

  await show(page, 'failed-first');
  await expect(
    page.getByRole('heading', { name: 'Fotos und Angaben', level: 1 }).filter({ visible: true }),
  ).toBeVisible();
  await expect(visibleText(page, 'Die Fotos und Angaben konnten nicht geladen werden')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Umwandeln', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Umwandeln', exact: true })).toBeEnabled();
});

test('the office asks for what is missing, and the customer’s link follows in the same press', async ({
  page,
}) => {
  await open(page, 'sent');
  await pressed(page, 'Noch etwas anfordern').click();
  const dialog = page.getByRole('dialog', { name: 'Noch etwas anfordern', exact: true });
  await expect(wantedField(page)).toBeFocused();
  await expect(dialog).not.toContainText('ersetzt');
  await pressed(page, 'Link erstellen').click();
  await expect(dialog).toContainText('Gib an, was noch fehlt.');
  await wantedField(page).fill('Typenschild');
  await pressed(page, 'Link erstellen').click();
  await expectHeldWrite(page, 'further-link');
  // The answer is lost: the repeat is the same attempt, and the text is still there.
  await answerHeldWrite(page, 'link_failed');
  await expect(dialog.getByRole('alert')).toContainText('Der Link konnte nicht erstellt werden.');
  await expect(wantedField(page)).toHaveValue('Typenschild');
  await pressed(page, 'Link erstellen').click();
  await expectHeldWrite(page, 'further-link', 'further-link');
  const [first, repeat] = await writes(page);
  expect(first).toMatchObject({ request: { wanted: 'Typenschild', replaces: null } });
  expect(repeat).toEqual(first);
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  const link = page.getByRole('dialog', { name: 'Link für Erika Beispiel', exact: true });
  await expect(link.getByRole('link', { name: 'WhatsApp', exact: true })).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\/491705550109\?/,
  );
});

test('a request somebody else asked meanwhile is replaced only once the page shows it', async ({ page }) => {
  await open(page, 'asked');
  await pressed(page, 'Noch etwas anfordern').click();
  const dialog = page.getByRole('dialog', { name: 'Noch etwas anfordern', exact: true });
  await expect(wantedField(page)).toHaveValue('Das <b>Typenschild</b>: https://boese.example.test/schild');
  await expect(dialog).toContainText('Die bisherige Anforderung wird damit ersetzt.');
  await wantedField(page).fill('Heizkörper');
  await pressed(page, 'Link erstellen').click();
  await expectHeldWrite(page, 'further-link');
  await answerHeldWrite(page, 'photo_case_changed');
  // The refusal refreshes the page behind the dialog.
  await show(page, 'asked-by-another');
  await expect(dialog.getByRole('alert')).toContainText('Hier hat sich gerade etwas geändert.');
  await expect(dialog).toContainText('Inzwischen ist etwas anderes angefordert: „Zählerstand“.');
  await expect(wantedField(page)).toHaveValue('Heizkörper');
  await pressed(page, 'Link erstellen').click();
  await expectHeldWrite(page, 'further-link', 'further-link');
  const [refused, next] = await writes(page);
  expect(refused).toMatchObject({ request: { replaces: '12790000-0000-4000-8000-000000000021' } });
  expect(next).toMatchObject({
    request: {
      replaces: '12790000-0000-4000-8000-000000000022',
      wanted: 'Heizkörper',
      // The refused attempt may name a request that was saved and has ended since: only a new one can be saved.
      attemptKey: expect.not.stringMatching(attemptOf(refused)),
    },
  });
});

test('an Anfrage somebody else ended leaves the typed text in the dialog and offers no link any more', async ({
  page,
}) => {
  await open(page, 'sent');
  await pressed(page, 'Noch etwas anfordern').click();
  const dialog = page.getByRole('dialog', { name: 'Noch etwas anfordern', exact: true });
  await wantedField(page).fill('Heizkörper');
  await pressed(page, 'Link erstellen').click();
  await expectHeldWrite(page, 'further-link');
  await answerHeldWrite(page, 'photo_case_not_open');
  // The refusal is enough, also when the refresh that follows it fails.
  for (const read of ['failed', 'converted'] as const) {
    await show(page, read);
    await expect(dialog.getByRole('alert')).toContainText('Diese Anfrage ist nicht mehr offen.');
    await expect(dialog).toContainText('Heizkörper');
    await expect(pressed(page, 'Link erstellen')).toHaveCount(0);
  }
  await discardDialogEdits(page);
  await expect(dialog).toHaveCount(0);
});

test('a refused withdrawal says why, also when the answer that refused it is on the page first', async ({
  page,
}) => {
  const REFUSAL = 'Der Kunde hat inzwischen alles geschickt.';
  const FAILED = 'Zurücknehmen hat nicht geklappt.';
  for (const [error, refused] of [
    ['photo_case_received', true],
    // Only the answer was lost: the request is gone, as the office wanted.
    ['withdraw_failed', false],
  ] as const) {
    await open(page, 'asked');
    await pressed(page, 'Anforderung zurücknehmen').click();
    await pressed(page, 'Zurücknehmen').click();
    await expectHeldWrite(page, 'withdraw');
    await show(page, 'answered');
    await answerHeldWrite(page, error);
    await expect(pressed(page, 'Noch etwas anfordern')).toBeEnabled();
    await expect(textInDom(page, REFUSAL).filter({ visible: true })).toHaveCount(refused ? 1 : 0);
    await expect(textInDom(page, FAILED)).toHaveCount(0);
  }
});

test('an open request shows its text and offers a reminder once it is due', async ({ page }) => {
  await open(page, 'asked', 375);
  await expect(visibleText(page, 'Das <b>Typenschild</b>: https://boese.example.test/schild')).toBeVisible();
  await expect(page.getByRole('link', { name: /boese/ })).toHaveCount(0);
  await expect(
    visibleText(page, 'Der Kunde hat den Link geöffnet, aber noch nichts geschickt.'),
  ).toBeVisible();
  await show(page, 'asked-due');
  await expect(pressed(page, 'Erinnern')).toBeVisible();
});

const WITHDRAWAL_WARNING =
  'Der Link funktioniert dann nicht mehr. Fotos, die der Kunde noch nicht abgeschickt hat, werden gelöscht. Was er vorher abgeschickt hat, bleibt.';

test('a request that is taken back leaves at once, keeps the focus on the page, and comes back with the reason', async ({
  page,
}) => {
  await open(page, 'asked');
  const withdraw = async () => {
    await pressed(page, 'Anforderung zurücknehmen').click();
    const confirmation = page.getByRole('alertdialog', { name: 'Anforderung zurücknehmen?', exact: true });
    await expect(confirmation).toContainText(WITHDRAWAL_WARNING);
    await confirmation.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Noch angefordert' })).toHaveCount(0);
    await expect(page.getByRole('status', { name: 'Anfrage wird gespeichert' })).toBeVisible();
    await expect(pressed(page, 'Noch etwas anfordern')).toBeDisabled();
    // The pressed button left with its section; the focus stays on the page.
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-focus-key')))
      .toBe('fall-anforderung');
  };
  await withdraw();
  await expectHeldWrite(page, 'withdraw');
  await answerHeldWrite(page, 'withdraw_failed');
  await expect(visibleText(page, 'Zurücknehmen hat nicht geklappt. Bitte versuche es erneut.')).toBeVisible();
  await expect(pressed(page, 'Anforderung zurücknehmen')).toBeEnabled();
  await withdraw();
  await expectHeldWrite(page, 'withdraw', 'withdraw');
  expect((await writes(page))[1]).toMatchObject({ requestId: '12790000-0000-4000-8000-000000000021' });
  await answerHeldWrite(page, null);
  await show(page, 'sent');
  await expect(pressed(page, 'Noch etwas anfordern')).toBeEnabled();
});

test('a withdrawal warns about unsent photos even when none is waiting', async ({ page }) => {
  await open(page, 'asked');
  await pressed(page, 'Anforderung zurücknehmen').click();
  const confirmation = page.getByRole('alertdialog', { name: 'Anforderung zurücknehmen?', exact: true });
  await expect(confirmation).toContainText(WITHDRAWAL_WARNING);
});

test('a confirmation never takes back a request that came while it was open', async ({ page }) => {
  await open(page, 'asked');
  await pressed(page, 'Anforderung zurücknehmen').click();
  const confirmation = page.getByRole('alertdialog', { name: 'Anforderung zurücknehmen?', exact: true });
  await expect(confirmation).toBeVisible();
  await show(page, 'asked-by-another');
  await expect(confirmation).toHaveCount(0);
  await expect(visibleText(page, 'Zählerstand')).toBeVisible();
  expect(await writes(page)).toEqual([]);
});

test('a further answer stands above the first sending, with what the office had asked for', async ({
  page,
}) => {
  await open(page, 'answered', 375);
  const titles = await sectionTitles(page);
  const later = titles.findIndex((title) => title.startsWith('Nachgereicht am 26.12.2026'));
  expect(later).toBeGreaterThanOrEqual(0);
  expect(later).toBeLessThan(titles.indexOf('Anliegen'));
  await expect(visibleText(page, 'Es klebt <i>unten</i>.')).toBeVisible();
  await expect(visibleText(page, 'Angefordert am 25.12.2026:')).toBeVisible();
  await expect(visibleText(page, 'Vom 25.12.2026')).toBeVisible();
  await expect(visibleText(page, 'Abgeschickt am 24.12.2026')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nachgereicht 1 groß ansehen', exact: true })).toBeVisible();
  await openDeletion(page);
  await page.getByRole('button', { name: 'Endgültig löschen', exact: true }).click();
  await expectHeldWrite(page, 'delete');
  expect((await writes(page))[0]).toMatchObject({ withRequest: true, answers: 1 });
});
