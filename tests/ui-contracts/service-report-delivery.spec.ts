import { expect, test, type Page } from '@playwright/test';
import { visibleText } from '../golden/support/steps/shared';
import { appFonts } from './app-fonts';
import { answerHeldWrite, openContractFixture } from './open-fixture';

// „Versand“ of a Servicebericht ("Sending a Servicebericht"): a send whose
// answer was lost is pressed again under the same attempt key, also after
// „Zurück“ and reopening the step, so the database replays it instead of
// sending or recording twice. A changed email or note is a new send, and a
// confirmed one closes the dialog with its Banner; reopened, the next starts
// from a new key.

/** Waits until the dialog issued its `count`th write and the gate holds it open; returns that write's attempt key. */
async function heldAttemptKey(page: Page, count: number): Promise<string> {
  await expect
    .poll(() =>
      page.evaluate(() => ({
        calls: window.uiContractWrites.calls.length,
        open: window.uiContractWrites.answer !== null,
      })),
    )
    .toEqual({ calls: count, open: true });
  const key = await page.evaluate((index) => {
    const input = window.uiContractWrites.calls[index]?.input;
    return input && typeof input === 'object' && 'attemptKey' in input ? String(input.attemptKey) : null;
  }, count - 1);
  expect(key, 'the write named no attempt key').not.toBeNull();
  return String(key);
}

test('an email whose answer was lost is sent again under its key, also after „Zurück“; a changed or confirmed one gets a new key', async ({
  page,
}) => {
  await openContractFixture(page, 'service-report-delivery');
  await page.getByRole('button', { name: 'Versand' }).click();
  const dialog = page.getByRole('dialog');
  const subject = dialog.getByLabel('Betreff');

  await dialog.getByRole('button', { name: 'Per E-Mail senden' }).click();
  await dialog.getByRole('button', { name: 'Senden' }).click();
  const first = await heldAttemptKey(page, 1);
  await answerHeldWrite(page, 'lost_answer');
  await expect(dialog.getByText('Die E-Mail konnte nicht versendet werden.', { exact: false })).toBeVisible();

  await dialog.getByRole('button', { name: 'Zurück' }).click();
  await dialog.getByRole('button', { name: 'Per E-Mail senden' }).click();
  await dialog.getByRole('button', { name: 'Senden' }).click();
  expect(await heldAttemptKey(page, 2), 'the same email after „Zurück“ was sent as a new one').toBe(first);
  await answerHeldWrite(page, 'lost_answer');

  await subject.fill('Servicebericht Lindenhof');
  await dialog.getByRole('button', { name: 'Senden' }).click();
  const changed = await heldAttemptKey(page, 3);
  expect(changed, 'a changed email replayed the earlier one').not.toBe(first);
  await answerHeldWrite(page, null);
  await expect(
    visibleText(page, 'Der Servicebericht ist an hausmeister@lindenhof.example versendet.'),
  ).toBeVisible();
  await expect(dialog, 'a confirmed send left its dialog open').toBeHidden();

  await page.getByRole('button', { name: 'Versand' }).click();
  await dialog.getByRole('button', { name: 'Per E-Mail senden' }).click();
  await expect(subject).toHaveValue(
    'Servicebericht zur Wartung vom 12.11.2037 – Haustechnik Sonnenberg GmbH',
  );
  await dialog.getByRole('button', { name: 'Senden' }).click();
  const next = await heldAttemptKey(page, 4);
  expect([first, changed], 'a new email after a confirmed send replayed an earlier one').not.toContain(next);
});

test('a send runs once at a time, its focus stays in the form and a wrong address leads to its field', async ({
  page,
}) => {
  await openContractFixture(page, 'service-report-delivery');
  await page.getByRole('button', { name: 'Versand' }).click();
  const dialog = page.getByRole('dialog');
  const recipient = dialog.getByLabel('Empfänger');
  const send = dialog.getByRole('button', { name: 'Senden' });
  const openEmail = dialog.getByRole('button', { name: 'Per E-Mail senden' });

  await openEmail.click();
  await expect(recipient, 'the step opened without a focused field').toBeFocused();
  await recipient.fill('hausmeister');
  await send.click();
  const wrong = dialog.getByText('Gib eine E-Mail-Adresse ein', { exact: false });
  await expect(wrong).toBeVisible();
  await expect(recipient).toBeFocused();
  await recipient.fill('hausmeister@lindenhof.example');
  await expect(wrong).toBeHidden();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);

  await send.click();
  const first = await heldAttemptKey(page, 1);
  await expect(recipient, 'the pressed button took the focus with it').toBeFocused();
  const fields = [recipient, dialog.getByLabel('Betreff'), dialog.getByLabel('Nachricht')];
  for (const field of fields)
    await expect(field, 'a field takes text that is thrown away').not.toBeEditable();
  await page.keyboard.press('Enter');
  await page.keyboard.type('x');
  await expect(recipient, 'the email changed while it was sent').toHaveValue('hausmeister@lindenhof.example');
  expect(await heldAttemptKey(page, 1), 'a second press sent the email twice').toBe(first);

  await answerHeldWrite(page, 'lost_answer');
  await expect(dialog.getByText('Die E-Mail konnte nicht versendet werden.', { exact: false })).toBeVisible();
  for (const field of fields) await expect(field, 'a failed send keeps its fields locked').toBeEditable();
  await expect(recipient, 'the failure took the focus with it').toBeFocused();
  await page.keyboard.press('Enter');
  expect(await heldAttemptKey(page, 2), 'the same email was sent as a new one').toBe(first);
  await answerHeldWrite(page, 'lost_answer');
  await dialog.getByRole('button', { name: 'Zurück' }).click();
  await expect(openEmail, 'the way back left the focus on the dialog').toBeFocused();
});

test('on a phone a retried read of the sends leaves the focus on a button the phone shows', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'service-report-delivery', { stylesheet: true, extraCss: appFonts() });
  await page.evaluate(() => {
    window.uiContractDeliveryReadFails = true;
  });
  await page.getByRole('button', { name: 'Versand' }).click();
  const dialog = page.getByRole('dialog');
  const retry = dialog.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeVisible();
  await page.evaluate(() => {
    window.uiContractDeliveryReadFails = false;
  });
  await retry.click();
  await expect(
    dialog.getByRole('button', { name: 'Als manuell versendet markieren' }),
    'the retry took the focus with it',
  ).toBeFocused();
});

test('a manual record keeps its note and key across „Zurück“ until it is confirmed, and the note waits for the answer', async ({
  page,
}) => {
  await openContractFixture(page, 'service-report-delivery');
  await page.getByRole('button', { name: 'Versand' }).click();
  const dialog = page.getByRole('dialog');
  const note = dialog.getByLabel('Notiz');
  const record = dialog.getByRole('button', { name: 'Als versendet markieren' });

  await dialog.getByRole('button', { name: 'Als manuell versendet markieren' }).click();
  await note.fill('per Post');
  await record.click();
  const first = await heldAttemptKey(page, 1);
  await expect(note, 'the note changed while its record was pending').not.toBeEditable();
  await expect(note, 'the pressed button took the focus with it').toBeFocused();
  await answerHeldWrite(page, 'lost_answer');
  await expect(dialog.getByText('Der Versand konnte nicht vermerkt werden.', { exact: false })).toBeVisible();
  await expect(note).toBeEditable();

  await dialog.getByRole('button', { name: 'Zurück' }).click();
  await dialog.getByRole('button', { name: 'Als manuell versendet markieren' }).click();
  await expect(note).toHaveValue('per Post');
  await record.click();
  expect(await heldAttemptKey(page, 2), 'the same record after „Zurück“ was recorded as a new one').toBe(
    first,
  );
  await answerHeldWrite(page, 'lost_answer');

  await note.fill('per Post am 21.11.');
  await record.click();
  const changed = await heldAttemptKey(page, 3);
  expect(changed, 'a different note replayed the earlier record').not.toBe(first);
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Der Servicebericht ist als manuell versendet vermerkt.')).toBeVisible();
  await expect(dialog, 'a confirmed record left its dialog open').toBeHidden();

  await page.getByRole('button', { name: 'Versand' }).click();
  await dialog.getByRole('button', { name: 'Als manuell versendet markieren' }).click();
  await expect(note).toHaveValue('');
  await record.click();
  const next = await heldAttemptKey(page, 4);
  expect([first, changed], 'a new record after a confirmed one replayed an earlier one').not.toContain(next);
});

test('on a phone held sideways the email step opens at its note, and a refusal keeps room for its field and buttons', async ({
  page,
}) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await openContractFixture(page, 'service-report-delivery', { stylesheet: true, extraCss: appFonts() });
  await page.evaluate(() => {
    window.uiContractDeliveryLong = true;
  });
  await page.getByRole('button', { name: 'Versand' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Per E-Mail senden' }).click();
  const recipient = dialog.getByLabel('Empfänger');
  await expect(recipient).toBeFocused();
  const note = dialog.getByText('Frag am besten beim Kunden nach', { exact: false });
  await expect(note).toBeInViewport();
  const opening = await note.evaluate((element) => {
    const body = element.closest('[data-slot="dialog-body"]');
    if (!body) throw new Error('The note stands outside the scrolling body.');
    const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight);
    const shown = body.getBoundingClientRect().bottom - element.getBoundingClientRect().top;
    return { scrolled: body.scrollTop, shownLines: Math.floor(shown / lineHeight) };
  });
  expect(opening.scrolled, 'the focus scrolled the note about the earlier email away').toBe(0);
  expect(opening.shownLines, 'the note does not start in view').toBeGreaterThanOrEqual(2);
  await expect(recipient, 'the note is not read with its field').toHaveAccessibleDescription(
    /ist unklar\. Frag am besten beim Kunden nach/,
  );
  await dialog.getByRole('button', { name: 'Senden' }).click();
  await heldAttemptKey(page, 1);
  await answerHeldWrite(page, 'lost_answer');
  await expect(dialog.getByText('Die E-Mail konnte nicht versendet werden.', { exact: false })).toBeVisible();

  await recipient.scrollIntoViewIfNeeded();
  await expect(recipient, 'the email’s scroll area cuts its field').toBeInViewport({ ratio: 1 });
  for (const name of ['Senden', 'Zurück']) {
    await expect(dialog.getByRole('button', { name }), `„${name}“ lies outside the screen`).toBeInViewport({
      ratio: 1,
    });
  }
});

test('the field’s problem is read with the note about an earlier email, and a step without that note shows its field', async ({
  page,
}) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await openContractFixture(page, 'service-report-delivery', { stylesheet: true, extraCss: appFonts() });
  await page.evaluate(() => {
    window.uiContractDeliveryLong = true;
  });
  await page.getByRole('button', { name: 'Versand' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Als manuell versendet markieren' }).click();
  const note = dialog.getByLabel('Notiz');
  await expect(note).toBeFocused();
  await expect(note, 'the focused field lies outside the screen').toBeInViewport({ ratio: 1 });

  await dialog.getByRole('button', { name: 'Zurück' }).click();
  await dialog.getByRole('button', { name: 'Per E-Mail senden' }).click();
  const recipient = dialog.getByLabel('Empfänger');
  await recipient.fill('hausmeister');
  await dialog.getByRole('button', { name: 'Senden' }).click();
  await expect(recipient).toHaveAccessibleDescription(/Gib eine E-Mail-Adresse ein.*ist unklar/);
  // An upright phone shows the note too, not only its screen reader text.
  await page.setViewportSize({ width: 375, height: 667 });
  const warning = dialog.getByText('Frag am besten beim Kunden nach', { exact: false });
  await warning.scrollIntoViewIfNeeded();
  await expect(warning).toBeInViewport({ ratio: 1 });
  // Transparent text, text for screen readers alone and text cut off after some lines still count as visible.
  await expect(warning).toBeVisible();
  const hidden = await warning.evaluate((element) => ({
    transparent: !element.checkVisibility({ opacityProperty: true }),
    below: element.scrollHeight - element.clientHeight,
    beside: element.scrollWidth - element.clientWidth,
  }));
  expect(hidden, 'the note is not readable as a whole').toEqual({
    transparent: false,
    below: 0,
    beside: 0,
  });
});

test('a record refused for a send added meanwhile keeps its note and needs a deliberate press', async ({
  page,
}) => {
  await openContractFixture(page, 'service-report-delivery');
  await page.getByRole('button', { name: 'Versand' }).click();
  const dialog = page.getByRole('dialog');
  const open = dialog.getByRole('button', { name: 'Als manuell versendet markieren' });
  await open.click();
  await dialog.getByLabel('Notiz').fill('per Post');
  await dialog.getByRole('button', { name: 'Als versendet markieren' }).click();
  await heldAttemptKey(page, 1);
  await page.evaluate(() => {
    window.uiContractDeliveryLong = true;
  });
  await answerHeldWrite(page, 'deliveries_changed');
  await expect(dialog.getByText(/^Bei diesem Versuch wurde nichts versendet oder vermerkt\./)).toBeVisible();
  await expect(dialog.getByText('E-Mail an rechnungen.und.berichte@', { exact: false })).toBeVisible();
  await open.click();
  await expect(dialog.getByLabel('Notiz')).toHaveValue('per Post');
  await dialog.getByRole('button', { name: 'Trotzdem vermerken' }).click();
  await heldAttemptKey(page, 2);
  const shown = await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input));
  expect(shown).toMatchObject([{ shownAttempts: 0 }, { shownAttempts: 1 }]);
});
