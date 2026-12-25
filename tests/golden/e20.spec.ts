import { expectDefined } from '../../lib/testing/spec-support/expect-defined';
import { expect, test } from './support/fixtures';
import { readSentRequest, releaseAutomations } from './support/db/photo-cases';
import { openAufgaben, requestTaskLink } from './support/steps/attention';
import { createPhotoLink, photoCaseStage, photoLinkCode, photoLinkDialog } from './support/steps/automations';
import {
  customerAnswer,
  customerStep,
  customerWords,
  fillCustomerContact,
  openCustomerContact,
  openCustomerPhone,
  openCustomerQuestions,
  redeemCustomerCode,
  sendCustomerEntry,
} from './support/steps/customer-photos';
import { dismissDialog, hydratedAndSettled } from './support/steps/interaction';
import { REQUEST_DETAIL_TEXT } from './support/steps/requests';
import { testData } from './support/steps/shared';

// E20 — „Fotos vor der Fahrt“ (@E20): what a customer sends through the office's link becomes an Anfrage. The rules
// and refusals below the browser belong to supabase/tests/photo_cases.sql and lib/photo-cases/*.test.ts, the states
// of the page to tests/ui-contracts/customer-photos.spec.ts.

test('Ein Kunde schickt sein Anliegen vom Handy, und im Büro rückt die Anzeige von selbst weiter @E20', async ({
  bueroPage,
  browser,
  baseURL,
  world,
}) => {
  const customer = testData`Erika Beispiel ${world.runId}`;
  await releaseAutomations(world.orgId);
  await bueroPage.goto('/automationen');
  await hydratedAndSettled(bueroPage);
  const address = await createPhotoLink(bueroPage, customer);
  const code = await photoLinkCode(photoLinkDialog(bueroPage, customer));
  await dismissDialog(photoLinkDialog(bueroPage, customer));
  await expect(photoCaseStage(bueroPage, 'Link gesendet', 1)).toBeVisible();

  const { context, page: phone } = await openCustomerPhone(browser, baseURL);
  try {
    await test.step('Der Kunde öffnet den Link, und das Büro sieht es ohne Neuladen', async () => {
      await openCustomerQuestions(phone, address, 'Heizung');
      await expect(photoCaseStage(bueroPage, 'Geöffnet', 1)).toBeVisible();
    });

    await test.step('Nach einem Neuladen stehen seine Angaben noch da', async () => {
      await customerAnswer(phone, 'Das warme Wasser').click();
      await customerWords(phone).fill('Seit heute früh bleibt das Wasser kalt.');
      await phone.reload();
      await expect(customerAnswer(phone, 'Das warme Wasser')).toBeChecked();
      await expect(customerWords(phone)).toHaveValue('Seit heute früh bleibt das Wasser kalt.');
    });

    await test.step('Er sendet, und der Link zeigt danach nur noch, dass alles da ist', async () => {
      await openCustomerContact(phone);
      await fillCustomerContact(phone);
      await sendCustomerEntry(phone);
      await expect(customerStep(phone, 'Alles ist angekommen')).toBeVisible();
      await phone.reload();
      await expect(customerStep(phone, 'Alles ist angekommen')).toBeVisible();
      expect(await context.cookies(), 'the page sets no cookie').toEqual([]);
    });
  } finally {
    await context.close();
  }

  await expect(photoCaseStage(bueroPage, 'Bereit', 1)).toBeVisible();
  const request = await readSentRequest(world.orgId, customer);
  await openAufgaben(bueroPage);
  await requestTaskLink(bueroPage, expectDefined(request.requestNumber, 'the number of the Anfrage')).click();
  await bueroPage.waitForURL(`**/anfragen/${request.id}`);
  await expect(bueroPage.getByText(REQUEST_DETAIL_TEXT.sentByCustomer)).toBeVisible();
  await expect(bueroPage.getByText('Was geht nicht? Das warme Wasser')).toBeVisible();
  await expect(bueroPage.getByText('Musterweg 5, 12345 Musterstadt')).toBeVisible();

  // The code the office read out opens the same case on another phone, once.
  for (const title of ['Alles ist angekommen', 'Geben Sie Ihren Code ein']) {
    const other = await openCustomerPhone(browser, baseURL);
    try {
      await other.page.goto('/fotos');
      await redeemCustomerCode(other.page, code);
      if (title === 'Geben Sie Ihren Code ein')
        await expect(other.page.getByText('Dieser Code passt nicht.')).toBeVisible();
      await expect(customerStep(other.page, title)).toBeVisible();
    } finally {
      await other.context.close();
    }
  }
});
