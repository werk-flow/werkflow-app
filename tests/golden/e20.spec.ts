import { expectDefined } from '../../lib/testing/spec-support/expect-defined';
import { expect, test } from './support/fixtures';
import { seedCustomer } from './support/db/customers';
import { readSentRequest, releaseAutomations, seedSentPhotoCase } from './support/db/photo-cases';
import { openAufgaben, requestTaskLink } from './support/steps/attention';
import {
  createPhotoLink,
  onePhotoArrived,
  openPhotoCase,
  photoCaseKeptForWork,
  photoCaseRow,
  photoCaseStage,
  photoLinkAddress,
  photoLinkCode,
  photoLinkDialog,
  photoLinkMessageButton,
  viewCasePhoto,
} from './support/steps/automations';
import {
  arrivedPhoto,
  customerAnswer,
  customerStep,
  customerWords,
  expectPhotoFromCustomer,
  fillCustomerContact,
  keptPhoto,
  onCustomerPhone,
  openCustomerContact,
  openCustomerPhotos,
  passCustomerPhotos,
  redeemCustomerCode,
  refusedCustomerCode,
  sendCustomerEntry,
  SENT_TEXTS,
  takeCustomerPhoto,
} from './support/steps/customer-photos';
import { documentOpenButton, documentViewer, expectDocumentImageShown } from './support/steps/documents';
import { dismissDialog, hydratedAndSettled } from './support/steps/interaction';
import {
  convertedJobLink,
  convertRequestToJobViaDialog,
  REQUEST_DETAIL_TEXT,
} from './support/steps/requests';
import { testData, visibleText } from './support/steps/shared';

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
  await createPhotoLink(bueroPage, customer);
  const dialog = photoLinkDialog(bueroPage, customer);
  const address = photoLinkAddress(await photoLinkMessageButton(dialog, 'E-Mail').getAttribute('href'));
  const code = await photoLinkCode(dialog).innerText();
  await dismissDialog(dialog);
  await expect(photoCaseStage(bueroPage, 'Link gesendet', 1)).toBeVisible();

  await onCustomerPhone(browser, baseURL, async (phone) => {
    await test.step('Der Kunde öffnet den Link, und das Büro sieht es ohne Neuladen', async () => {
      await openCustomerPhotos(phone, address, 'Heizung');
      await expect(photoCaseStage(bueroPage, 'Geöffnet', 1)).toBeVisible();
    });

    await test.step('Sein Foto kommt an, übersteht ein Neuladen, und das Büro sieht nur die Zahl', async () => {
      await takeCustomerPhoto(phone);
      await expect(arrivedPhoto(phone)).toBeVisible();
      await phone.reload();
      await expect(keptPhoto(phone)).toBeVisible();
      await photoCaseStage(bueroPage, 'KI hat geprüft', 1).click();
      await expect(onePhotoArrived(bueroPage)).toBeVisible();
      await passCustomerPhotos(phone, 'Heizung', 3);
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
      expect(await phone.context().cookies(), 'the page sets no cookie').toEqual([]);
    });
  });

  // Other tests of this organization leave customers in „Bereit“, so its number says nothing about this one.
  await expect(photoCaseStage(bueroPage, 'KI hat geprüft', 0)).toBeVisible();
  await photoCaseStage(bueroPage, 'Bereit').click();
  await expect(photoCaseRow(bueroPage, customer)).toBeVisible();
  const request = await readSentRequest(world.orgId, customer);
  await openAufgaben(bueroPage);
  await requestTaskLink(bueroPage, expectDefined(request.requestNumber, 'the number of the Anfrage')).click();
  await bueroPage.waitForURL(`**/anfragen/${request.id}`);
  for (const text of [REQUEST_DETAIL_TEXT.sentByCustomer, ...SENT_TEXTS])
    await expect(visibleText(bueroPage, text)).toBeVisible();
  const photo = `Ganzes Gerät zu ${request.requestNumber}.jpg`;
  await documentOpenButton(bueroPage, photo).click();
  await expectDocumentImageShown(documentViewer(bueroPage, photo), photo);
  await bueroPage.goto('/dokumente?view=all');
  await expectPhotoFromCustomer(bueroPage, photo);

  // The code the office read out opens the same case on another phone, once.
  for (const title of ['Alles ist angekommen', 'Geben Sie Ihren Code ein']) {
    await onCustomerPhone(browser, baseURL, async (other) => {
      await other.goto('/fotos');
      await redeemCustomerCode(other, code);
      if (title === 'Geben Sie Ihren Code ein') await expect(refusedCustomerCode(other)).toBeVisible();
      await expect(customerStep(other, title)).toBeVisible();
    });
  }
});

test('Aus einem abgeschickten Fall macht das Büro einen Auftrag, und die Fotos hängen am Auftrag @E20', async ({
  bueroPage,
  world,
}) => {
  const customer = testData`Familie Brandstetter ${world.runId}`;
  const requestNumber = testData`ANF-${world.runId}-20`;
  const { clientId } = await seedCustomer({
    orgId: world.orgId,
    actorId: world.users.buero.id,
    name: customer,
  });
  await seedSentPhotoCase(world, {
    customer,
    requestNumber,
    details: 'Die Heizung geht immer wieder aus.',
    photos: [
      { slot: 'geraet', readability: 'lesbar' },
      { slot: 'typenschild', readability: 'unscharf' },
    ],
    request: { clientId },
  });

  await bueroPage.goto('/automationen?schritt=bereit');
  await hydratedAndSettled(bueroPage);
  await openPhotoCase(bueroPage, customer);
  for (const text of ['Die Heizung geht immer wieder aus.', 'Gut zu erkennen', 'Unscharf'])
    await expect(visibleText(bueroPage, text)).toBeVisible();
  await viewCasePhoto(bueroPage, 'Typenschild');

  await convertRequestToJobViaDialog(bueroPage);
  await expect(photoCaseKeptForWork(bueroPage)).toBeVisible();
  await convertedJobLink(bueroPage).click();
  await bueroPage.waitForURL('**/auftraege/*');
  for (const title of ['Ganzes Gerät', 'Typenschild'])
    await expect(documentOpenButton(bueroPage, `${title} zu ${requestNumber}.jpg`)).toBeVisible();
});
