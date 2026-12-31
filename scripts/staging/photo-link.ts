import { randomBytes } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

import { casePdfName, photoCheckWords } from '../../lib/photo-cases/case-page';
import { askForBetterPhoto } from '../../lib/photo-cases/customer-messages';
import { PHOTO_MOTIFS, type PhotoMotif } from '../../lib/photo-cases/customer-motifs';
import { photoCaseHref } from '../../lib/photo-cases/list-page';
import { flawOf, PHOTO_READABILITIES } from '../../lib/photo-cases/photo-check';
import { PHOTO_CASE_STAGE_LABELS, type PhotoCaseStage } from '../../lib/photo-cases/stages';
import { requestDetailHref } from '../../lib/requests/types';
import { STAGING_ORIGIN } from '../../lib/testing/staging/boundary';
import { caseUsage, checkChart } from '../../lib/testing/staging/photo-link';
import { namedStep, newRunId, StagingFailure } from '../../lib/testing/staging/runs';
import { uuidSchema } from '../../lib/validation/uuid';
import {
  askCustomer,
  createPhotoLink,
  openPhotoCase,
  photoCaseSection,
  photoCaseStage,
  photoLinkAddress,
  photoLinkDialog,
  photoLinkMessageButton,
  viewCasePhoto,
} from '../../tests/golden/support/steps/automations';
import {
  answerFurtherRequest,
  arrivedPhoto,
  customerAnswer,
  customerStep,
  customerWords,
  fillCustomerContact,
  openCustomerContact,
  openCustomerPhotos,
  sendCustomerEntry,
} from '../../tests/golden/support/steps/customer-photos';
import {
  customerCreateDialog,
  customerCreateSubmit,
  customerFormField,
  inlineCustomerCreateButton,
} from '../../tests/golden/support/steps/customers';
import { documentOpenButton } from '../../tests/golden/support/steps/documents';
import { dismissDialog, hydrated, hydratedAndSettled } from '../../tests/golden/support/steps/interaction';
import {
  convertedJobLink,
  convertToJobSubmit,
  requestConvertButton,
} from '../../tests/golden/support/steps/requests';
import { customerPicker } from '../../tests/golden/support/steps/shared';
import {
  loadKit,
  readDev,
  readPhotoAttempts,
  runPhotoJourney,
  signIn,
  waitFor,
  withStagingBrowser,
  type Actor,
  type RunOrganization,
} from './kit';
import { onboardAdmin } from './onboarding';

const kit = loadKit();
const runId = newRunId(new Date(), randomBytes(3).toString('hex'));
const customer = 'Jule Musterbogen';
const details = 'Seit heute früh bleibt das Wasser kalt.';
const motifs = PHOTO_MOTIFS.heizung;
const network = { timeout: 30_000 };

async function prepare(actor: Actor): Promise<RunOrganization> {
  const org = await withStagingBrowser(kit, (page) => onboardAdmin(kit, page, actor, 'card'));
  await waitFor(
    'automation release after signup (check the scheduled build and provisionPhotoJourneyRelease logs)',
    async () => {
      const [row] = await readDev(kit, org, { table: 'automation_releases', columns: ['organization_id'] });
      return row?.organization_id === org.id ? row : null;
    },
    network.timeout,
  );
  kit.log('automation release verified', { organization: org.id });
  return org;
}

async function linkForCustomer(page: Page, actor: Actor): Promise<string> {
  await signIn(page, actor);
  await expect(page).toHaveURL(/\/dashboard/);
  await hydrated(page);
  await page.getByRole('link', { name: 'Automationen', exact: true }).click();
  await expect(page).toHaveURL(`${STAGING_ORIGIN}/automationen`);
  await hydratedAndSettled(page);
  await createPhotoLink(page, customer);
  return issuedLink(page);
}

async function issuedLink(page: Page): Promise<string> {
  const dialog = photoLinkDialog(page, customer);
  const message = await photoLinkMessageButton(dialog, 'E-Mail').getAttribute('href');
  const link = new URL(photoLinkAddress(message), STAGING_ORIGIN);
  kit.secrets.push(link.hash.slice(1));
  // The golden step returns only the path. Check the actual host before handing the link on.
  if (!new URL(message ?? '').searchParams.get('body')?.split('\n').includes(link.href))
    throw new StagingFailure('The customer link does not lead to staging.');
  await dismissDialog(dialog);
  return link.href;
}

function watchChart(office: Page) {
  const charts: number[][] = [];
  let reloaded = false;
  office.on('domcontentloaded', () => {
    reloaded = true;
  });
  return async (stage: PhotoCaseStage) =>
    namedStep(`chart ${stage}`, async () => {
      await expect(photoCaseStage(office, PHOTO_CASE_STAGE_LABELS[stage], 1)).toBeVisible(network);
      const labels = await office.getByRole('button', { name: /\d+ Kunden?$/ }).allTextContents();
      charts.push(labels.map((label) => Number(/(\d+)\s*Kunden?$/.exec(label)?.[1])));
      if (reloaded) throw new StagingFailure('The office page reloaded during the journey.');
      if (stage === 'bereit') checkChart(charts);
      kit.log('chart', { stage });
    });
}

type Observe = ReturnType<typeof watchChart>;

async function chooseJpeg(phone: Page, motif: PhotoMotif): Promise<void> {
  const jpeg = await phone.evaluate((slot) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 800;
    const pen = canvas.getContext('2d');
    if (!pen) throw new Error('No canvas.');
    // The first exposure is completely dark.
    pen.fillStyle = '#080808';
    pen.fillRect(0, 0, canvas.width, canvas.height);
    if (slot === 'typenschild') {
      pen.fillStyle = 'white';
      pen.fillRect(20, 20, 1160, 760);
      pen.fillStyle = 'black';
      pen.font = 'bold 62px sans-serif';
      [
        'HEIZKESSEL',
        'Hersteller: Musterfunke',
        'Modell: Nebel 42',
        'Baujahr: 2019',
        'Seriennummer: MF-123',
      ].forEach((line, index) => pen.fillText(line, 70, 145 + 125 * index));
    } else if (slot === 'anzeige') {
      pen.fillStyle = '#a4f5c2';
      pen.fillRect(80, 120, 1040, 560);
      pen.fillStyle = 'black';
      pen.font = 'bold 90px monospace';
      pen.fillText('Störung', 160, 300);
      pen.font = 'bold 200px monospace';
      pen.fillText('E 42', 160, 555);
    }
    return canvas.toDataURL('image/jpeg').split(',')[1];
  }, motif.slot);
  if (!jpeg) throw new StagingFailure('Could not draw the JPEG.');
  const [picker] = await Promise.all([
    phone.waitForEvent('filechooser', network),
    phone.getByRole('button', { name: 'Foto aufnehmen oder auswählen' }).click(),
  ]);
  await picker.setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') });
}

async function unreadablePhoto(phone: Page, motif: PhotoMotif, observe: Observe): Promise<string> {
  // Let the office see the upload before a fast check can supersede it. The original request still
  // goes through the kit's route, with the same body, and the server gives the real answer. The gate
  // stays registered: a one-time route (`times`) also sends the request past the kit, without the bypass.
  const gate = Promise.withResolvers<void>();
  await phone.route('**/api/fotos/foto-pruefen', async (route) => {
    await gate.promise;
    await route.fallback();
  });
  try {
    await chooseJpeg(phone, motif);
    await observe('fotos');
  } finally {
    gate.resolve();
  }
  const prompt = phone.getByRole('status').filter({ hasText: 'Geht es noch einmal' });
  await expect(prompt).toBeVisible(network);
  await observe('geprueft');
  const message = await prompt.innerText();
  for (const verdict of PHOTO_READABILITIES) {
    const flaw = flawOf(verdict);
    if (flaw && askForBetterPhoto(motif, flaw) === message.trim()) return photoCheckWords(flaw, motif.wanted);
  }
  throw new StagingFailure('The request for another photo gave no known reason.');
}

async function sendCase(phone: Page, link: string, observe: Observe) {
  await phone.setViewportSize({ width: 375, height: 800 });
  await openCustomerPhotos(phone, link, 'Heizung');
  await observe('geoeffnet');

  const checks: { title: string; note: string }[] = [];
  for (const [index, motif] of motifs.entries()) {
    await namedStep(`photo ${index + 1}`, async () => {
      await expect(
        customerStep(phone, `Foto ${index + 1} von ${motifs.length}: ${motif.title}`),
      ).toBeVisible();
      if (index === 0)
        checks.push({ title: motif.title, note: await unreadablePhoto(phone, motif, observe) });
      else {
        await chooseJpeg(phone, motif);
        await expect(arrivedPhoto(phone)).toBeVisible(network);
        checks.push({ title: motif.title, note: photoCheckWords('lesbar', motif.wanted) });
      }
      // A quality warning leaves the button labelled „Weiter“. „Trotzdem weiter“ is for upload failures.
      await phone.getByRole('button', { name: 'Weiter', exact: true }).click();
    });
  }
  await expect(customerStep(phone, 'Heizung')).toBeVisible();
  for (const answer of ['Das warme Wasser', 'Seit heute', 'Ja']) {
    await customerAnswer(phone, answer).click();
    await expect(customerAnswer(phone, answer)).toBeChecked();
  }
  await customerWords(phone).fill(details);
  await openCustomerContact(phone);
  await fillCustomerContact(phone);
  await sendCustomerEntry(phone);
  await expect(customerStep(phone, 'Alles ist angekommen')).toBeVisible(network);
  kit.log('customer sent the case', { photos: checks.length });
  return checks;
}

async function reviewCase(page: Page, checks: Awaited<ReturnType<typeof sendCase>>): Promise<string> {
  await photoCaseStage(page, 'Bereit', 1).click();
  await openPhotoCase(page, customer);
  await expect(photoCaseSection(page, 'Anliegen')).toContainText(details);
  for (const { title, note } of checks) {
    const tile = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('img', { name: title, exact: true }) });
    await expect(tile).toContainText(note);
    await viewCasePhoto(page, title);
  }
  kit.log('case photos and checks shown');
  const request = photoCaseSection(page, 'Anfrage').getByRole('link');
  await expect(request).toHaveText(/^ANF-/);
  return request.innerText();
}

async function followUp(office: Page, org: RunOrganization, request: string): Promise<void> {
  const wanted = 'Bitte schicken Sie ein Foto der Rohre unter der Heizung.';
  const words = 'Die Rohre sind trocken.';
  await askCustomer(office, customer, wanted);
  const link = await issuedLink(office);
  await expect(photoCaseSection(office, 'Noch angefordert')).toContainText(wanted);
  const progress = await readDev(kit, org, {
    table: 'photo_case_progress',
    columns: ['id', 'open_round_id', 'request_id'],
  });
  const [row] = progress;
  if (progress.length !== 1 || !row) throw new StagingFailure('Expected one sent case.');
  const caseId = uuidSchema.parse(row.id);
  const roundId = uuidSchema.parse(row.open_round_id);
  await expect(office).toHaveURL(`${STAGING_ORIGIN}${photoCaseHref(caseId)}`);
  await expect(photoCaseSection(office, 'Anfrage').getByRole('link')).toHaveAttribute(
    'href',
    requestDetailHref(uuidSchema.parse(row.request_id)),
  );
  await withStagingBrowser(
    kit,
    async (phone) => {
      await phone.setViewportSize({ width: 375, height: 800 });
      await phone.goto(link);
      await hydrated(phone);
      await answerFurtherRequest(phone, wanted, words);
    },
    org,
  );
  const answer = photoCaseSection(office, /^Nachgereicht am /);
  for (const text of [wanted, words]) await expect(answer).toContainText(text, network);
  await expect(photoCaseSection(office, 'Noch angefordert')).toHaveCount(0);
  await viewCasePhoto(office, 'Nachgereicht 1');
  const rounds = await readDev(kit, org, {
    table: 'photo_case_rounds',
    columns: ['id', 'case_id', 'answered_at'],
  });
  if (rounds.length !== 1 || !rounds.some((r) => r.id === roundId && r.case_id === caseId && r.answered_at))
    throw new StagingFailure('The answer did not reach the open request of this case.');
  const charges = caseUsage(
    motifs.map((motif) => motif.slot),
    await readPhotoAttempts(kit, org, caseId),
  );
  charges.photos.forEach((usage, index) => kit.log('photo', { photo: index + 1, ...usage }));
  kit.log('case total', charges.total);
  await office.getByRole('button', { name: 'Als PDF', exact: true }).click();
  const open = office.getByRole('link', { name: 'PDF öffnen', exact: true });
  await expect(open).toHaveAttribute('href', /^blob:/, network);
  await expect(office.getByRole('link', { name: 'Herunterladen', exact: true })).toHaveAttribute(
    'download',
    casePdfName(request),
  );
  const url = await open.getAttribute('href');
  if (!url) throw new StagingFailure('The case PDF has no address.');
  const [pdf] = await Promise.all([office.context().waitForEvent('page', network), open.click()]);
  await expect(pdf).toHaveURL(url, network);
  await expect.poll(() => pdf.evaluate(() => document.contentType)).toBe('application/pdf');
  await pdf.close();
  kit.log('follow-up answered and case PDF opened');
}

async function createJob(page: Page, request: string): Promise<void> {
  await requestConvertButton(page).click();
  const dialog = page.getByRole('dialog', { name: 'Anfrage umwandeln' });
  await customerPicker(dialog).click();
  await inlineCustomerCreateButton(page).click();
  const form = customerCreateDialog(page);
  await customerFormField(form, 'name').fill(customer);
  await customerCreateSubmit(page).click();
  await expect(form).toBeHidden(network);
  await expect(dialog.getByRole('combobox').filter({ hasText: customer })).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Auftragsnummer' })).toHaveValue(/.+/);
  await convertToJobSubmit(dialog).click();
  await expect(dialog).toBeHidden(network);
  await convertedJobLink(page).click();
  await expect(page).toHaveURL(/\/auftraege\/[^/]+$/);
  const titles = [...motifs.map((motif) => motif.title), 'Nachgereicht 1'];
  for (const title of titles)
    await expect(documentOpenButton(page, `${title} zu ${request}.jpg`)).toBeVisible();
  kit.log('all photos on the Auftrag', { photos: titles.length });
}

async function journey(actor: Actor): Promise<void> {
  const org = await namedStep('onboarding', () => prepare(actor));
  await withStagingBrowser(
    kit,
    async (office) => {
      const link = await namedStep('office link', () => linkForCustomer(office, actor));
      const observe = watchChart(office);
      await observe('gesendet');
      const checks = await namedStep('customer', () =>
        withStagingBrowser(kit, (phone) => sendCase(phone, link, observe), org),
      );
      await observe('bereit');
      const request = await namedStep('office case', () => reviewCase(office, checks));
      await namedStep('follow-up and PDF', () => followUp(office, org, request));
      await namedStep('conversion', () => createJob(office, request));
    },
    org,
  );
}

process.exitCode = (await runPhotoJourney(kit, runId, journey)) ? 0 : 1;
