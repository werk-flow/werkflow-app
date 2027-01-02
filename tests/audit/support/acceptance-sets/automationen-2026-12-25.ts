import { expect, type Locator, type Page } from '@playwright/test';
import type { PhotoVerdict } from '../../../../lib/photo-cases/photo-check';
import type { PhotoCaseStage } from '../../../../lib/photo-cases/stages';
import { releaseAutomations, seedPhotoLink, seedSentPhotoCase } from '../../../golden/support/db/photo-cases';
import { seedFurtherRequest } from '../../../golden/support/db/photo-case-rounds';
import { photoCaseMenuButton, photoCaseRow } from '../../../golden/support/steps/automations';
import {
  arrivedPhoto,
  customerAnswer,
  customerStep,
  customerWords,
  fillCustomerContact,
  openCustomerContact,
  openCustomerPhotos,
  openCustomerQuestions,
  redeemCustomerCode,
  refusedCustomerCode,
  sendCustomerEntry,
  takeCustomerPhoto,
} from '../../../golden/support/steps/customer-photos';
import { visibleText } from '../../../golden/support/steps/shared';
import type { TestWorld } from '../../../golden/support/world';
import { stateCaptureId } from '../acceptance-state-plan';
import type { StandaloneCapture } from '../acceptance-standalone';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import { ensureArrivedPhotos, ensureCustomerPhoto } from '../customer-photo-fixtures';
import { routeFirst } from '../network';
import { CASE_PAGE_CAPTURES } from '../photo-case-page-captures';

const screen = {
  role: 'admin',
  route: '/automationen',
  widths: [1280, 375],
  schemes: ['light', 'dark'],
} as const;
const filled = {
  ...screen,
  destination: async (world) => {
    await ensureArrivedPhotos(world);
    return { route: '/automationen' };
  },
} as const satisfies Partial<SetCapture>;

/** Presses „Link erstellen“ without a name: the field is marked and takes the focus. */
async function refuseEmpty(scope: Locator): Promise<void> {
  await scope.getByRole('button', { name: 'Link erstellen', exact: true }).click();
  await expect(scope.getByText('Bitte gib einen Namen ein.')).toBeVisible();
}

/** Shows the customers of one stage, which the address names. */
const inStage = (stage: PhotoCaseStage) =>
  ({
    ...filled,
    destination: async (world) => {
      await ensureArrivedPhotos(world);
      return { route: `/automationen?schritt=${stage}` };
    },
  }) as const satisfies Partial<SetCapture>;

const customerPage = {
  screen: '/fotos',
  widths: [375, 1280],
  schemes: ['light', 'dark'],
} as const satisfies Partial<StandaloneCapture>;

const openLink = async (page: Page, world: TestWorld): Promise<void> => {
  await page.goto(await seedPhotoLink(world));
  await expect(customerStep(page, 'Was ist bei Ihnen los?')).toBeVisible();
};
const openPhotos = async (page: Page, world: TestWorld): Promise<void> =>
  openCustomerPhotos(page, await seedPhotoLink(world), 'Heizung');
const openQuestions = async (page: Page, world: TestWorld): Promise<void> => {
  await openCustomerQuestions(page, await seedPhotoLink(world));
  await customerAnswer(page, 'Das warme Wasser').click();
  await customerWords(page).fill('Seit heute früh bleibt das Wasser kalt.');
};
const openContact = async (page: Page, world: TestWorld): Promise<void> => {
  await openQuestions(page, world);
  await openCustomerContact(page);
};

const CHECK = '**/api/fotos/foto-pruefen';
/** Answers every check with `verdict`, once `after` holds. */
const answerChecks = async (page: Page, verdict: PhotoVerdict, after?: Promise<void>): Promise<void> => {
  await page.route(CHECK, async (route) => {
    await after;
    await route.fulfill({ json: { verdict } });
  });
};
/** Takes the photo of the type plate, the second one of a heating. */
const takePlate = async (page: Page, world: TestWorld): Promise<void> => {
  await openPhotos(page, world);
  await page.getByRole('button', { name: 'Ohne Foto weiter', exact: true }).click();
  await expect(customerStep(page, 'Foto 2 von 3: Typenschild')).toBeVisible();
  await takeCustomerPhoto(page);
};

/** Opens the link of a further request; every visit gets a sent case of its own. */
const openFurther = async (page: Page, world: TestWorld, withdrawn = false): Promise<void> => {
  const caseId = await seedSentPhotoCase(world, {
    customer: 'Erika Beispiel',
    requestNumber: `ANF-${crypto.randomUUID().slice(0, 8)}`,
    photos: [],
  });
  const wanted = 'Ein Foto vom Typenschild der Heizung. Es klebt meist unten am Gerät.';
  await page.goto(await seedFurtherRequest(world, caseId, { wanted, withdrawn }));
  await expect(
    customerStep(page, withdrawn ? 'Sie müssen nichts mehr schicken' : 'Es fehlt noch etwas'),
  ).toBeVisible();
};

// The page behind the link, step by step (werk-flow/werkflow-planning#1277). Every visit opens a link of its own.
const customerSteps: readonly StandaloneCapture[] = [
  { id: 'kunde-start', ...customerPage, visit: openLink },
  {
    id: 'kunde-thema',
    ...customerPage,
    visit: async (page, world) => {
      await openLink(page, world);
      await page.getByRole('button', { name: 'Los geht’s', exact: true }).click();
    },
  },
  { id: 'kunde-foto', ...customerPage, visit: openPhotos },
  {
    id: 'kunde-foto-angekommen',
    ...customerPage,
    visit: async (page, world) => {
      await openPhotos(page, world);
      await takeCustomerPhoto(page);
      await expect(arrivedPhoto(page)).toBeVisible();
    },
  },
  {
    id: 'kunde-foto-nicht-angekommen',
    ...customerPage,
    visit: async (page, world) => {
      await page.route('**/api/fotos/foto-ticket', (route) => route.abort());
      await openPhotos(page, world);
      await takeCustomerPhoto(page);
      await expect(page.getByRole('button', { name: 'Noch einmal übertragen', exact: true })).toBeVisible();
    },
  },
  {
    id: 'kunde-foto-wird-geprueft',
    ...customerPage,
    visit: async (page, world) => {
      await page.route(CHECK, () => undefined);
      await openPhotos(page, world);
      await takeCustomerPhoto(page);
      await expect(visibleText(page, 'Dieses Foto ist da und wird noch geprüft.')).toBeVisible();
    },
    running: (page) =>
      page
        .getByRole('status')
        .filter({ hasText: 'Dieses Foto ist da und wird noch geprüft.' })
        .locator('[data-slot="spinner"]'),
  },
  {
    id: 'kunde-foto-unscharf',
    ...customerPage,
    visit: async (page, world) => {
      await answerChecks(page, 'unscharf');
      await openPhotos(page, world);
      await takeCustomerPhoto(page);
      await expect(visibleText(page, 'Das Foto ist da, aber unscharf.')).toBeVisible();
    },
  },
  {
    id: 'kunde-foto-nicht-zu-sehen',
    ...customerPage,
    visit: async (page, world) => {
      await answerChecks(page, 'nicht_zu_sehen');
      await takePlate(page, world);
      await expect(visibleText(page, 'aber das Typenschild ist nicht zu sehen.')).toBeVisible();
    },
  },
  {
    id: 'kunde-kontakt-besseres-foto',
    ...customerPage,
    visit: async (page, world) => {
      // The answer comes after the customer went on, so the last step names the photo.
      const leftTheStep = Promise.withResolvers<void>();
      await answerChecks(page, 'nicht_zu_sehen', leftTheStep.promise);
      await takePlate(page, world);
      await expect(visibleText(page, 'Dieses Foto ist da und wird noch geprüft.')).toBeVisible();
      await page.getByRole('button', { name: 'Weiter', exact: true }).click();
      const answered = page.waitForResponse(CHECK);
      leftTheStep.resolve();
      await answered;
      await page.getByRole('button', { name: 'Ohne Foto weiter', exact: true }).click();
      await page.getByRole('button', { name: 'Trotzdem weiter', exact: true }).click();
      await expect(visibleText(page, 'Das Typenschild ist auf dem Foto nicht zu sehen.')).toBeVisible();
    },
  },
  { id: 'kunde-fragen', ...customerPage, visit: openQuestions },
  {
    id: 'kunde-kontakt',
    ...customerPage,
    visit: async (page, world) => {
      await openContact(page, world);
      await fillCustomerContact(page);
    },
  },
  {
    id: 'kunde-kontakt-luecke',
    ...customerPage,
    visit: async (page, world) => {
      await openContact(page, world);
      await sendCustomerEntry(page);
      await expect(page.getByRole('button', { name: 'Trotzdem senden', exact: true })).toBeVisible();
    },
  },
  {
    id: 'kunde-gesendet',
    ...customerPage,
    visit: async (page, world) => {
      await page.goto(await seedPhotoLink(world, 'received'));
      await expect(customerStep(page, 'Alles ist angekommen')).toBeVisible();
    },
  },
  { id: 'kunde-nachreichen', ...customerPage, visit: async (page, world) => openFurther(page, world) },
  {
    id: 'kunde-nachreichen-foto-fehlt',
    ...customerPage,
    visit: async (page, world) => {
      await openFurther(page, world);
      await takeCustomerPhoto(page);
      await expect(visibleText(page, 'Foto 1 ist da.')).toBeVisible();
      // Only this photo fails: the next width visits the same page again, and its first photo must arrive.
      await routeFirst(page, 1, '**/api/fotos/foto-ticket', (route) => route.abort());
      await takeCustomerPhoto(page);
      await expect(page.getByRole('button', { name: 'Noch einmal übertragen', exact: true })).toBeVisible();
    },
  },
  {
    id: 'kunde-zurueckgenommen',
    ...customerPage,
    visit: async (page, world) => openFurther(page, world, true),
  },
  {
    id: 'kunde-unbekannter-link',
    ...customerPage,
    visit: async (page) => {
      await page.goto(`/fotos#${'x'.repeat(43)}`);
      await expect(customerStep(page, 'Dieser Link gilt nicht mehr')).toBeVisible();
    },
  },
  { id: 'kunde-code', ...customerPage },
  {
    id: 'kunde-code-falsch',
    ...customerPage,
    visit: async (page) => {
      await redeemCustomerCode(page, 'ACDE-FGHJ');
      await expect(refusedCustomerCode(page)).toBeVisible();
    },
  },
  {
    id: stateCaptureId('kunde-start', 'loading'),
    ...customerPage,
    state: 'loading',
    visit: async (page, world) => {
      await page.route('**/api/fotos/oeffnen', () => undefined);
      await page.goto(await seedPhotoLink(world));
    },
  },
  {
    id: stateCaptureId('kunde-start', 'error'),
    ...customerPage,
    state: 'error',
    visit: async (page, world) => {
      await page.route('**/api/fotos/oeffnen', (route) => route.abort());
      await page.goto(await seedPhotoLink(world));
    },
  },
  { id: 'kunde-datenschutz', ...customerPage, screen: '/fotos/datenschutz' },
];

// werk-flow/werkflow-planning#1276: „Automationen“ with its chart, a stage's customers and the photo link. The page
// reads on the server, so its failed read is the server render's region error, which no browser capture can force.
acceptanceSet({
  id: 'automationen-2026-12-25',
  captures: [
    { id: 'admin-automationen', ...filled, view: { kind: 'page' } },
    {
      // The fill reaches under the row's menu, as it does for a selected row.
      id: 'admin-automationen-zeile',
      ...filled,
      view: { kind: 'page' },
      act: async (scope) => photoCaseRow(scope.page(), 'Familie Oberländer').getByRole('link').hover(),
    },
    {
      id: 'admin-automationen-menue',
      ...filled,
      view: { kind: 'page' },
      act: async (scope) => {
        await photoCaseMenuButton(scope.page(), 'Familie Oberländer').click();
        await scope.page().getByRole('menuitem', { name: 'Löschen' }).hover();
      },
    },
    { id: 'buero-automationen-fotos', ...inStage('fotos'), role: 'buero', view: { kind: 'page' } },
    { id: 'buero-automationen-bereit', ...inStage('bereit'), role: 'buero', view: { kind: 'page' } },
    {
      id: stateCaptureId('admin-automationen', 'loading'),
      ...filled,
      view: { kind: 'page' },
      state: 'loading',
    },
    {
      id: 'admin-automationen-leer',
      ...screen,
      view: { kind: 'page' },
      session: 'outsider',
      destination: async (world) => {
        await releaseAutomations(world.outsider.orgId);
        return { route: '/automationen' };
      },
    },
    {
      id: 'admin-neuer-link',
      ...filled,
      view: { kind: 'dialog', opener: 'settings.photo-link' },
      act: refuseEmpty,
    },
    {
      id: 'admin-link-weitergeben',
      ...filled,
      view: { kind: 'dialog', opener: 'settings.photo-link-reminder' },
    },
    {
      id: 'buero-dokumente-vom-kunden',
      ...screen,
      role: 'buero',
      view: { kind: 'page' },
      destination: async (world) => {
        await ensureCustomerPhoto(world);
        return { route: '/dokumente?view=all' };
      },
    },
    { id: 'admin-kunde-loeschen', ...filled, view: { kind: 'dialog', opener: 'settings.photo-case-delete' } },
    ...CASE_PAGE_CAPTURES,
  ],
  standalone: customerSteps,
});
