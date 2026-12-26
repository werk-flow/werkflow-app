import { randomBytes } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

import { photoCheckWords } from '../../lib/photo-cases/case-page';
import { askForBetterPhoto } from '../../lib/photo-cases/customer-messages';
import { PHOTO_MOTIFS, type PhotoMotif } from '../../lib/photo-cases/customer-motifs';
import { flawOf, PHOTO_READABILITIES } from '../../lib/photo-cases/photo-check';
import { PHOTO_CASE_STAGE_LABELS, type PhotoCaseStage } from '../../lib/photo-cases/stages';
import { STAGING_ORIGIN } from '../../lib/testing/staging/boundary';
import { caseUsage, checkChart } from '../../lib/testing/staging/photo-link';
import { namedStep, newRunId, runOrganizationName, StagingFailure } from '../../lib/testing/staging/runs';
import { uuidSchema } from '../../lib/validation/uuid';
import {
  createPhotoLink,
  openPhotoCase,
  photoCaseSection,
  photoCaseStage,
  photoLinkDialog,
  viewCasePhoto,
} from '../../tests/golden/support/steps/automations';
import {
  arrivedPhoto,
  customerAnswer,
  customerStep,
  customerWords,
  fillCustomerContact,
  openCustomerContact,
  sendCustomerEntry,
} from '../../tests/golden/support/steps/customer-photos';
import {
  customerCreateDialog,
  customerCreateSubmit,
  customerFormField,
  inlineCustomerCreateButton,
} from '../../tests/golden/support/steps/customers';
import { documentOpenButton } from '../../tests/golden/support/steps/documents';
import { dismissDialog, hydrated } from '../../tests/golden/support/steps/interaction';
import {
  convertedJobLink,
  convertToJobSubmit,
  requestConvertButton,
} from '../../tests/golden/support/steps/requests';
import { customerPicker } from '../../tests/golden/support/steps/shared';
import {
  cleanUp,
  createActor,
  failureLine,
  loadKit,
  payInCheckout,
  readDev,
  runOrganization,
  signIn,
  waitFor,
  withStagingBrowser,
  type Actor,
  type RunOrganization,
} from './kit';

const kit = loadKit();
const runId = newRunId(new Date(), randomBytes(3).toString('hex'));
const customer = 'Jule Musterbogen';
const details = 'Seit heute früh bleibt das Wasser kalt.';
const motifs = PHOTO_MOTIFS.heizung;
const network = { timeout: 30_000 };

async function prepare(actor: Actor): Promise<RunOrganization> {
  const org = await withStagingBrowser(kit, async (page) => {
    await signIn(page, actor);
    await page.goto('/upgrade');
    await hydrated(page);
    await page.getByRole('button', { name: 'Weiter zur Zahlung' }).click();
    await payInCheckout(page, 'card');
    await hydrated(page);
    await page.getByLabel('Name der Organisation').fill(runOrganizationName(runId));
    await page.getByRole('button', { name: 'Organisation erstellen' }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: 'Organisation erstellt — Du bist jetzt Admin.' }),
    ).toBeVisible(network);
    await expect(page).toHaveURL(/\/dashboard/);
    return runOrganization(kit, actor);
  });
  kit.log('waiting for the lead to release automations', { organization: org.id });
  await waitFor(
    'automation release',
    async () => {
      const [row] = await readDev(kit, org, { table: 'automation_releases', columns: ['organization_id'] });
      return row?.organization_id === org.id ? org : null;
    },
    10 * 60_000,
  );
  return org;
}

async function linkForCustomer(page: Page, actor: Actor): Promise<string> {
  await signIn(page, actor);
  await expect(page).toHaveURL(/\/dashboard/);
  await hydrated(page);
  await page.getByRole('link', { name: 'Automationen', exact: true }).click();
  await expect(page).toHaveURL(`${STAGING_ORIGIN}/automationen`);
  await expect(page.locator('html')).toHaveAttribute('data-realtime-postgres-state', 'ready', network);
  await createPhotoLink(page, customer);
  const dialog = photoLinkDialog(page, customer);
  const link = new URL(await dialog.getByText(/^https:\/\/\S+\/fotos#[A-Za-z0-9]{43}$/).innerText());
  kit.secrets.push(link.hash.slice(1));
  if (link.origin !== STAGING_ORIGIN || link.pathname !== '/fotos' || link.username || link.password)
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
  // goes through the kit's route, with the same body, and the server gives the real answer.
  const gate = Promise.withResolvers<void>();
  await phone.route(
    '**/api/fotos/foto-pruefen',
    async (route) => {
      await gate.promise;
      await route.fallback();
    },
    { times: 1 },
  );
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

async function sendCase(phone: Page, link: string, org: RunOrganization, observe: Observe) {
  await phone.setViewportSize({ width: 375, height: 800 });
  await phone.goto(link);
  await expect(phone.getByText('Riecht es nach Gas?', { exact: true })).toBeVisible();
  await hydrated(phone);
  await phone.getByRole('button', { name: 'Los geht’s' }).click();
  await expect(customerStep(phone, 'Worum geht es?')).toBeVisible();
  await observe('geoeffnet');
  await phone.getByRole('button', { name: 'Heizung', exact: true }).click();

  const runs: string[] = [];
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
      // Checks run one at a time here. Only the new run can belong to this photo.
      const attempts = await readDev(kit, org, { table: 'ai_run_attempts', columns: ['run_id'] });
      const fresh = new Set(
        attempts.map((row) => uuidSchema.parse(row.run_id)).filter((id) => !runs.includes(id)),
      );
      const [id] = fresh;
      if (!id || fresh.size !== 1) throw new StagingFailure('Expected one new photo check in the ledger.');
      runs.push(id);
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
  kit.log('customer sent the case', { photos: runs.length });
  await reportUsage(org, runs);
  return checks;
}

async function reportUsage(org: RunOrganization, runs: string[]): Promise<void> {
  const charges = caseUsage(
    runs,
    await readDev(kit, org, {
      table: 'ai_run_attempts',
      columns: [
        'run_id',
        'input_tokens',
        'cache_read_tokens',
        'cache_write_tokens',
        'output_tokens',
        'cost_micro_usd',
      ],
    }),
  );
  charges.photos.forEach((usage, index) => kit.log('photo', { photo: index + 1, ...usage }));
  kit.log('case total', charges.total);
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
  for (const { title } of motifs)
    await expect(documentOpenButton(page, `${title} zu ${request}.jpg`)).toBeVisible();
  kit.log('all photos on the Auftrag', { photos: motifs.length });
}

async function journey(): Promise<void> {
  const actor = await createActor(kit, runId);
  kit.log('actor created', { actor: actor.id });
  const org = await namedStep('onboarding', () => prepare(actor));
  await withStagingBrowser(
    kit,
    async (office) => {
      const link = await namedStep('office link', () => linkForCustomer(office, actor));
      const observe = watchChart(office);
      await observe('gesendet');
      const checks = await namedStep('customer', () =>
        withStagingBrowser(kit, (phone) => sendCase(phone, link, org, observe), org),
      );
      await observe('bereit');
      const request = await namedStep('office case', () => reviewCase(office, checks));
      await namedStep('conversion', () => createJob(office, request));
    },
    org,
  );
}

kit.log('run', { run: runId });
let passed = false;
try {
  await journey();
  passed = true;
} catch (error) {
  // -- A failed journey exits nonzero after both cleanup passes.
  kit.log('photo-link failed', { reason: failureLine(kit, error) });
} finally {
  passed = (await cleanUp(kit, runId)) && passed;
  passed = (await cleanUp(kit, null)) && passed;
}
kit.log('photo-link', { run: runId, result: passed ? 'passed' : 'failed' });
process.exitCode = passed ? 0 : 1;
