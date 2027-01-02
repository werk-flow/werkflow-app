import { expect, test } from '@playwright/test';
import { visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// „Versenden“ on a sent offer's revisions (components/angebote/offer-revision-delivery.tsx):
// the newest revision takes an email, which closes the dialog, and a retry; a revision a later one
// replaced lists its sends read-only and offers neither, also when only the
// dialog's read knows of the later revision.

test('the newest revision is sent by email and retried; a replaced revision lists its sends and offers no send', async ({
  page,
}) => {
  await openContractFixture(page, 'offer-delivery');
  const main = page.getByRole('region', { name: 'Aktuelle Seite' });

  await main.getByRole('button', { name: 'Versand ansehen' }).click();
  const replaced = page.getByRole('dialog', { name: 'Angebot versenden' });
  await expect(replaced.getByText('Ersetzt durch Revision 2', { exact: false })).toBeVisible();
  await expect(replaced.getByText('E-Mail an verwaltung@lindenhof.example')).toBeVisible();
  await expect(replaced.getByRole('button', { name: 'Per E-Mail senden' })).toHaveCount(0);
  await expect(replaced.getByRole('button', { name: 'Erneut senden' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(replaced).toBeHidden();

  await main.getByRole('button', { name: 'Versenden' }).click();
  const newest = page.getByRole('dialog', { name: 'Angebot versenden' });
  await expect(
    newest.getByText('Revision 2 an Hausverwaltung Lindenhof GmbH', { exact: false }),
  ).toBeVisible();
  await expect(newest.getByRole('button', { name: 'Erneut senden' })).toBeEnabled();
  await expect(newest.getByRole('button', { name: 'Als manuell versendet markieren' })).toHaveCount(0);
  await newest.getByRole('button', { name: 'Per E-Mail senden' }).click();
  await expect(newest.getByLabel('Empfänger')).toHaveValue('einkauf@lindenhof.example');
  const send = newest.getByRole('button', { name: 'Senden' });
  await send.click();
  await expect(send, 'the send shows no pending state while its answer is held').toBeDisabled();
  await expect(newest.getByLabel('Empfänger'), 'the pressed button took the focus with it').toBeFocused();
  await page.keyboard.type('x');
  await expect(newest.getByLabel('Empfänger'), 'the email changed while it was sent').toHaveValue(
    'einkauf@lindenhof.example',
  );
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Das Angebot ist an einkauf@lindenhof.example versendet.')).toBeVisible();
  await expect(newest, 'a confirmed send left its dialog open').toBeHidden();
});

test('„Erneut senden“ retries the failed email of the newest revision, pending until its answer', async ({
  page,
}) => {
  await openContractFixture(page, 'offer-delivery');
  await page
    .getByRole('region', { name: 'Aktuelle Seite' })
    .getByRole('button', { name: 'Versenden' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Angebot versenden' });
  const retry = dialog.getByRole('button', { name: 'Erneut senden' });
  await expect(
    dialog.getByText('E-Mail an verwaltung@lindenhof.example'),
    'the failed delivery does not name its recipient before the retry',
  ).toBeVisible();
  await retry.click();
  await expect(retry, 'the retry shows no pending state while its answer is held').toBeDisabled();
  expect(
    await page.evaluate(() => window.uiContractWrites.calls.at(-1)),
    'the retry did not name the failed delivery and the attempt the row showed',
  ).toEqual({
    kind: 'retryOfferRevisionDelivery',
    input: { deliveryId: '98400000-0000-4000-8000-000000000601', expectedAttempt: 1 },
  });
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'E-Mail an verwaltung@lindenhof.example versendet.')).toBeVisible();
});

test('a stale page’s newest revision turns read-only when its read names a later revision', async ({
  page,
}) => {
  await openContractFixture(page, 'offer-delivery');
  await page
    .getByRole('region', { name: 'Veraltete Seite' })
    .getByRole('button', { name: 'Versenden' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Angebot versenden' });
  await expect(dialog.getByText('Ersetzt durch Revision 5', { exact: false })).toBeVisible();
  await expect(dialog.getByText('E-Mail an verwaltung@lindenhof.example')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Per E-Mail senden' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Erneut senden' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('region', { name: 'Veraltete Seite' }).getByRole('button', { name: 'Versand ansehen' }),
  ).toBeVisible();
});

test('an offer a colleague sent meanwhile shows that send and goes out again only after a deliberate press', async ({
  page,
}) => {
  await openContractFixture(page, 'offer-delivery');
  await page
    .getByRole('region', { name: 'Aktuelle Seite' })
    .getByRole('button', { name: 'Versenden' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Angebot versenden' });
  const open = dialog.getByRole('button', { name: 'Per E-Mail senden' });
  const changed = dialog.getByText(/^Bei diesem Versuch wurde nichts versendet oder vermerkt\./);
  await open.click();
  const text = dialog.getByLabel('Nachricht');
  await text.fill('Anbei unser Angebot.');
  await dialog.getByRole('button', { name: 'Senden', exact: true }).dblclick();
  await page.evaluate(() => {
    window.uiContractOfferResent = true;
  });
  await answerHeldWrite(page, 'deliveries_changed');
  await expect(changed).toBeVisible();
  await expect(dialog.getByText('E-Mail an post@lindenhof.example')).toBeVisible();

  await open.click();
  await expect(text, 'the refusal dropped the typed email').toHaveValue('Anbei unser Angebot.');
  await dialog.getByRole('button', { name: 'Trotzdem senden' }).click();
  const inputs = await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input));
  expect(inputs).toMatchObject([
    { shownAttempts: 1, text: 'Anbei unser Angebot.' },
    { shownAttempts: 2, text: 'Anbei unser Angebot.' },
  ]);
});

test('an Enter held through the refusal sends nothing, and the untouched email keeps its recipient', async ({
  page,
}) => {
  await openContractFixture(page, 'offer-delivery');
  await page
    .getByRole('region', { name: 'Aktuelle Seite' })
    .getByRole('button', { name: 'Versenden' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Angebot versenden' });
  const open = dialog.getByRole('button', { name: 'Per E-Mail senden' });
  const recipient = dialog.getByLabel('Empfänger');
  await open.click();
  await expect(recipient).toBeFocused();
  await page.keyboard.down('Enter');
  await expectHeldWrite(page, 'sendOfferRevisionEmail');
  await page.evaluate(() => {
    window.uiContractOfferResent = true;
  });
  await answerHeldWrite(page, 'deliveries_changed');
  await expect(dialog.locator('#delivery-changed')).toBeFocused();
  // Each further `down` of a held key repeats it.
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(recipient, 'the held key opened the email step again').toHaveCount(0);

  await open.click();
  await expect(recipient).toHaveValue('einkauf@lindenhof.example');
  await dialog.getByRole('button', { name: 'Trotzdem senden' }).click();
  await expectHeldWrite(page, 'sendOfferRevisionEmail', 'sendOfferRevisionEmail');
  const [refused, deliberate] = await page.evaluate(() =>
    window.uiContractWrites.calls.map((call) => call.input),
  );
  expect(deliberate).toEqual({ ...Object(refused), shownAttempts: 2 });
});

test('an offer sent between its list and the email step returns to the list first', async ({ page }) => {
  await openContractFixture(page, 'offer-delivery');
  await page
    .getByRole('region', { name: 'Aktuelle Seite' })
    .getByRole('button', { name: 'Versenden' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Angebot versenden' });
  const open = dialog.getByRole('button', { name: 'Per E-Mail senden' });
  await expect(open).toBeEnabled();
  await page.evaluate(() => {
    window.uiContractOfferResent = true;
  });
  await open.click();
  await expect(dialog.getByText('E-Mail an post@lindenhof.example')).toBeVisible();
  await expect(dialog.getByLabel('Empfänger')).toHaveCount(0);
  await open.click();
  await expect(dialog.getByRole('button', { name: 'Trotzdem senden' })).toBeEnabled();
});
