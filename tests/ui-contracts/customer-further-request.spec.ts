import { expect, test, type Page } from '@playwright/test';
import { settleTransitions } from '@/lib/testing/scheme';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { appFonts } from './app-fonts';
import { choosePhoto } from './customer-photo-steps';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The page behind a link for what the office asked for later (docs/features/automations.md): it shows that request as
// text and nothing of what was sent before, and nothing the customer adds is lost without a word.

const DRAFT_KEY = 'werkflow:fotos:further';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const text = (page: Page) => page.getByRole('textbox', { name: 'Möchten Sie etwas dazu schreiben?' });
const lastWrite = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.at(-1)?.input);
const draftOf = (page: Page) => page.evaluate((key) => window.sessionStorage.getItem(key), DRAFT_KEY);

/** How far „Absenden“ stands below the text field: the notice between them must not move it. */
async function sendOffset(page: Page) {
  // Measure after the button has sprung back from its press.
  await settleTransitions(page);
  const [send, field] = await Promise.all([button(page, 'Absenden').boundingBox(), text(page).boundingBox()]);
  return (send?.y ?? NaN) - (field?.y ?? NaN);
}

async function openLink(page: Page, answer: string, draft?: object): Promise<void> {
  await page.setViewportSize({ width: 375, height: 800 });
  await openContractFixture(page, 'customer-photos', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Geben Sie Ihren Code ein',
  });
  await page.evaluate(
    ([key, kept]) => {
      if (kept) window.sessionStorage.setItem(key, kept);
      window.location.hash = 'further';
    },
    [DRAFT_KEY, draft ? JSON.stringify(draft) : ''] as const,
  );
  await expectHeldWrite(page, 'open');
  await answerHeldWrite(page, answer);
}

test('the request stands as text, and an answer without a photo or a word is asked for one', async ({
  page,
}) => {
  await openLink(page, 'asked');
  await expect(heading(page, 'Es fehlt noch etwas')).toBeVisible();
  await expect(visibleText(page, 'Riecht es nach Gas?')).toBeVisible();
  await expect(
    visibleText(page, 'Ein Foto vom <b>Typenschild</b>:\nhttps://boese.example.test/klick'),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /boese/ })).toHaveCount(0);
  await button(page, 'Absenden').click();
  await expect(page.getByRole('alert')).toContainText(
    'Bitte fügen Sie ein Foto hinzu oder schreiben Sie etwas.',
  );
  expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await text(page).fill('Unten.');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await text(page).fill(' ');
  await button(page, 'Absenden').click();
  await expect(page.getByRole('alert')).toContainText('Bitte fügen Sie');
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await answerHeldWrite(page, null);
});

test('„Absenden“ waits for a photo on its way, and a failed sending keeps photo and words', async ({
  page,
}) => {
  await openLink(page, 'asked');
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  await expect(visibleText(page, 'Foto 1 wird übertragen.')).toBeVisible();
  await text(page).fill('Es klebt unten.');
  await button(page, 'Absenden').click();
  await expect(visibleText(page, 'Sobald die Fotos da sind, wird alles abgesendet.')).toBeVisible();
  await answerHeldWrite(page, null);
  await expectHeldWrite(page, 'open', 'storePhoto', 'answer');
  const first = await lastWrite(page);
  expect(first).toMatchObject({ token: 'further', requestId: 'request', text: 'Es klebt unten.' });
  await answerHeldWrite(page, 'unavailable');
  await expect(page.getByRole('alert')).toContainText('sind aber noch da.');
  const failedOffset = await sendOffset(page);
  await button(page, 'Absenden').click();
  await expectHeldWrite(page, 'open', 'storePhoto', 'answer', 'answer');
  await expect(visibleText(page, 'Ihre Angaben werden gesendet.')).toBeVisible();
  expect(await sendOffset(page)).toBe(failedOffset);
  expect(await lastWrite(page)).toEqual(first);
  await answerHeldWrite(page, null);
  await expect(heading(page, 'Alles ist angekommen')).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText('Dann rufen Sie bitte an.');
  expect(await draftOf(page)).toBeNull();
});

test('a photo that did not arrive holds everything back until it is sent again or removed', async ({
  page,
}) => {
  await openLink(page, 'asked');
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  await answerHeldWrite(page, 'unavailable');
  await expect(page.getByRole('alert')).toContainText('Foto 1: Das Foto ist nicht angekommen');
  await text(page).fill('Es klebt unten.');
  await button(page, 'Absenden').click();
  await expect(visibleText(page, 'Es wurde noch nichts gesendet, denn ein Foto ist nicht')).toBeVisible();
  await button(page, 'Noch einmal übertragen').click();
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto');
  await answerHeldWrite(page, 'unavailable');
  await button(page, 'Foto 1 entfernen').click();
  // The server may hold a photo whose answer was lost, so it is removed before anything is sent.
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto', 'removePhoto');
  await expect(button(page, 'Foto aufnehmen oder auswählen')).toBeFocused();
  await answerHeldWrite(page, null);
  await button(page, 'Absenden').click();
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto', 'removePhoto', 'answer');
  expect(await lastWrite(page)).toMatchObject({ photoIds: [] });
});

test('a photo that could not be removed stays named until it is, and its place is not used again', async ({
  page,
}) => {
  await openLink(page, 'asked_photo');
  await button(page, 'Foto 1 entfernen').click();
  await expectHeldWrite(page, 'open', 'removePhoto');
  await answerHeldWrite(page, 'unavailable');
  await expect(page.getByRole('alert')).toContainText('Foto 1 ist noch nicht entfernt');
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'removePhoto', 'storePhoto');
  await answerHeldWrite(page, null);
  // The kept photo is in the second place, so the new one stands before it.
  await expect(visibleText(page, 'Foto 1 ist da.')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Foto 2 ist noch nicht entfernt');
  await button(page, 'Noch einmal entfernen').click();
  await expectHeldWrite(page, 'open', 'removePhoto', 'storePhoto', 'removePhoto');
  await expect(visibleText(page, 'Foto 2 wird noch entfernt.')).toBeVisible();
  await answerHeldWrite(page, null);
  await expect(button(page, 'Noch einmal entfernen')).toHaveCount(0);
  await expect(visibleText(page, 'Foto 1 ist da.')).toBeVisible();
});

test('a photo that is gone on the server is asked for again before anything is sent', async ({ page }) => {
  await openLink(page, 'asked_photo');
  await expect(visibleText(page, 'Foto 1 ist da.')).toBeVisible();
  await button(page, 'Absenden').click();
  await expectHeldWrite(page, 'open', 'answer');
  expect(await lastWrite(page)).toMatchObject({ text: '', photoIds: ['kept'] });
  await answerHeldWrite(page, 'photo_missing');
  await expect(visibleText(page, 'Es wurde noch nichts gesendet')).toBeVisible();
  await expect(button(page, 'Anderes Foto')).toBeVisible();
});

test('no more than five photos can be added', async ({ page }) => {
  await openLink(page, 'asked');
  const kinds: string[] = [];
  for (let photo = 1; photo <= 5; photo += 1) {
    await expect(button(page, 'Foto aufnehmen oder auswählen')).toBeEnabled();
    await button(page, 'Foto aufnehmen oder auswählen').click();
    await choosePhoto(page, 200);
    kinds.push('storePhoto');
    await expectHeldWrite(page, 'open', ...kinds);
    await answerHeldWrite(page, null);
    await expect(visibleText(page, `Foto ${photo} ist da.`)).toBeVisible();
  }
  await expect(button(page, 'Foto aufnehmen oder auswählen')).toBeDisabled();
  await button(page, 'Foto 3 entfernen').click();
  // The place is free once the server let go of its photo, and the focus lands on the button that opened.
  await expectHeldWrite(page, 'open', ...kinds, 'removePhoto');
  await expect(button(page, 'Foto aufnehmen oder auswählen')).toBeDisabled();
  await answerHeldWrite(page, null);
  await expect(button(page, 'Foto aufnehmen oder auswählen')).toBeEnabled();
  await expect(button(page, 'Foto aufnehmen oder auswählen')).toBeFocused();
});

test('words for a question the office replaced say so until they are changed', async ({ page }) => {
  await openLink(page, 'asked', { text: '4711', requestId: 'before' });
  await expect(text(page)).toHaveValue('4711');
  await expect(visibleText(page, 'Das haben Sie zur vorigen Frage geschrieben.')).toBeVisible();
  // Another reload still knows which question they belong to.
  expect(await draftOf(page)).toContain('"requestId":"before"');
  await text(page).fill('Zwölf Jahre');
  await expect.poll(() => draftOf(page)).toContain('"requestId":"request"');
  await expect(textInDom(page, 'Das haben Sie zur vorigen Frage geschrieben.')).toHaveCount(0);
});

test('a page the phone dropped comes back with the words and names the photo it lost', async ({ page }) => {
  await openLink(page, 'asked', {
    text: 'Es klebt unten.',
    unsettled: [{ id: 'lost', topic: 'nachgereicht', slot: 'eins', wanted: true }],
  });
  await expect(text(page)).toHaveValue('Es klebt unten.');
  await expect(page.getByRole('alert')).toContainText('Foto 1: Dieses Foto ist nicht angekommen');
  await expect(button(page, 'Anderes Foto')).toBeVisible();
});

for (const [label, held] of [
  ['with the first press', false],
  ['also when a photo already failed for it', true],
] as const)
  test(`a request that was taken back says so ${label}, and the words stay readable`, async ({ page }) => {
    await openLink(page, 'asked');
    await text(page).fill('Es klebt unten.');
    if (held) {
      await choosePhoto(page, 200);
      await expectHeldWrite(page, 'open', 'storePhoto');
      await answerHeldWrite(page, 'photo_case_withdrawn');
      await expect(page.getByRole('alert')).toContainText('Dieses Foto wird nicht mehr gebraucht.');
    }
    await button(page, 'Absenden').click();
    if (!held) {
      await expectHeldWrite(page, 'open', 'answer');
      await answerHeldWrite(page, 'photo_case_withdrawn');
    }
    await expect(heading(page, 'Sie müssen nichts mehr schicken')).toBeVisible();
    await expect(
      visibleText(page, 'braucht nichts weiter von Ihnen. Sie können diese Seite schließen.'),
    ).toBeVisible();
    await expect(visibleText(page, 'Es klebt unten.')).toBeVisible();
  });

test('a link whose request was taken back opens with the same words', async ({ page }) => {
  await openLink(page, 'withdrawn');
  await expect(heading(page, 'Sie müssen nichts mehr schicken')).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText('Das hatten Sie geschrieben');
});

test('a tab that still holds words says so when the answer had been sent elsewhere', async ({ page }) => {
  await openLink(page, 'sent', { text: 'Es klebt unten.' });
  await expect(visibleText(page, 'Haben Sie seitdem etwas geändert? Dann rufen Sie bitte an.')).toBeVisible();
  expect(await draftOf(page)).toBeNull();
});

test('a finished photo alone needs a call after another tab answered, but a removed one does not', async ({
  page,
}) => {
  const warning = 'Haben Sie seitdem etwas geändert? Dann rufen Sie bitte an.';
  await openLink(page, 'asked');
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Foto 1 ist da.')).toBeVisible();
  await openLink(page, 'sent');
  await expect(visibleText(page, warning)).toBeVisible();
  expect(await draftOf(page)).toBeNull();

  await openLink(page, 'asked_photo');
  await button(page, 'Foto 1 entfernen').click();
  await expectHeldWrite(page, 'open', 'removePhoto');
  await answerHeldWrite(page, null);
  await expect(page.getByRole('main')).not.toContainText('Foto 1');
  await openLink(page, 'sent');
  await expect(heading(page, 'Alles ist angekommen')).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(warning);
});
