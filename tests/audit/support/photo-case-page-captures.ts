import { expect } from '@playwright/test';
import { putStorageObject } from '../../../lib/storage/r2';
import {
  makeReminderDue,
  readSentRequest,
  REMINDED_CUSTOMER,
  seedSentPhotoCase,
} from '../../golden/support/db/photo-cases';
import { seedPhotoReadings } from '../../golden/support/db/photo-case-readings';
import { seedFurtherRequest } from '../../golden/support/db/photo-case-rounds';
import { createAdminClient } from '../../golden/support/db/shared';
import { expectDefined } from '../../../lib/testing/spec-support/expect-defined';
import type { TestWorld } from '../../golden/support/world';
import { stateCaptureId } from './acceptance-state-plan';
import type { SetCapture } from './acceptance-sets';
import { PHOTOS } from './company/photo';
import { prepareLayoutDetails } from './layout-fixtures';
import { ensurePhotoCases } from './photo-case-fixtures';
import { surfaceFixture } from './surface-fixtures';

// werk-flow/werkflow-planning#1279: the page of one customer's case, before and after it is sent.

/** What a sent photo of the captures shows: a drawing, or a file the browser cannot read as a picture. */
const DRAWINGS = {
  geraet: PHOTOS.trapBefore,
  typenschild: PHOTOS.risers,
  anzeige: PHOTOS.dampCeiling,
  eins: PHOTOS.risers,
} as const;

const DRAWN_SLOTS = ['geraet', 'typenschild', 'anzeige', 'eins'] as const satisfies (keyof typeof DRAWINGS)[];

/** The address of a sent case of its own per name, with drawn photos; `unreadable` breaks the photo of one motif. */
async function ensureDrawnCase(
  world: TestWorld,
  name: string,
  input: Parameters<typeof seedSentPhotoCase>[1] & { withReadings?: boolean },
  unreadable?: keyof typeof DRAWINGS,
  further?: Parameters<typeof seedFurtherRequest>[2],
): Promise<string> {
  const id = await surfaceFixture(world, `photo-case.${name}`, async () => {
    const caseId = await seedSentPhotoCase(world, input);
    if (input.withReadings) await seedPhotoReadings(world, caseId);
    if (further) await seedFurtherRequest(world, caseId, further);
    const { data: files } = await createAdminClient()
      .from('photo_case_files')
      .select('slot, documents(storage_path)')
      .eq('organization_id', world.orgId)
      .eq('case_id', caseId)
      .throwOnError();
    for (const { slot: stored, documents } of files) {
      const slot = expectDefined(
        DRAWN_SLOTS.find((name) => name === stored),
        `a drawing for ${stored}`,
      );
      const path = expectDefined(documents?.storage_path, `the document of the photo ${slot}`);
      await putStorageObject({
        organizationId: world.orgId,
        path,
        body: slot === unreadable ? Buffer.from('kein Bild') : DRAWINGS[slot](),
        contentType: 'image/png',
      });
    }
    return caseId;
  });
  return `/automationen/${id}`;
}

/** The address of a seeded customer's case. */
async function photoCaseAddress(world: TestWorld, customer: string): Promise<string> {
  await ensurePhotoCases(world);
  const { data } = await createAdminClient()
    .from('photo_cases')
    .select('id')
    .eq('organization_id', world.orgId)
    .eq('customer_name', customer)
    .single()
    .throwOnError();
  return `/automationen/${data.id}`;
}

const screen = {
  role: 'buero',
  route: '/automationen/[caseId]',
  widths: [1280, 375],
  schemes: ['light', 'dark'],
  view: { kind: 'page' },
} as const;

const manyPhotos: SetCapture['destination'] = async (world) => ({
  route: await ensureDrawnCase(world, 'viele-fotos', {
    customer: 'Erika Beispiel',
    requestNumber: 'ANF-2026-0911',
    withReadings: true,
    details:
      'Seit heute früh bleibt das Wasser kalt, und unter dem Gerät steht eine kleine Pfütze. Der Druck war gestern schon niedrig.\n\nWas geht nicht? Beides\nSeit wann ist das so? Seit heute',
    answers: { betroffen: 'beides', seit: 'heute' },
    photos: [
      { slot: 'geraet', readability: 'lesbar' },
      { slot: 'typenschild', readability: 'lesbar' },
      { slot: 'anzeige', readability: 'lesbar' },
    ],
  }),
});
const WANTED = 'Ein Foto vom Typenschild der Heizung. Es klebt meist unten am Gerät.';
const ONE_PHOTO = {
  details: 'Die Heizung wird nur noch lauwarm und verliert Druck.',
  photos: [{ slot: 'geraet', readability: 'lesbar' }],
} as const;
/** The office waits for something the customer still has to send. */
const askedAgain: SetCapture['destination'] = async (world) => ({
  route: await ensureDrawnCase(
    world,
    'noch-angefordert',
    { customer: 'Erika Beispiel', requestNumber: 'ANF-2026-0916', ...ONE_PHOTO },
    undefined,
    { wanted: WANTED },
  ),
});
const answeredAgain: SetCapture['destination'] = async (world) => ({
  route: await ensureDrawnCase(
    world,
    'nachgereicht',
    { customer: 'Hausverwaltung Rosengarten', requestNumber: 'ANF-2026-0917', ...ONE_PHOTO },
    undefined,
    { wanted: WANTED, answer: { text: 'Das Schild klebt unten am Gerät.', photos: 1 } },
  ),
});
const waiting: SetCapture['destination'] = async (world) => {
  const route = await photoCaseAddress(world, REMINDED_CUSTOMER);
  await makeReminderDue(world);
  return { route };
};

/** Captures of the set `automationen-2026-12-25`, which the page's slice adds to it. */
export const CASE_PAGE_CAPTURES: readonly SetCapture[] = [
  {
    ...screen,
    id: 'anfrage-fotolink',
    route: '/anfragen/[requestId]',
    destination: async (world) => {
      const customer = 'Familie Mustertal';
      await ensureDrawnCase(world, 'anfrage-fotolink', {
        customer,
        requestNumber: 'ANF-2026-0991',
        ...ONE_PHOTO,
      });
      const request = await readSentRequest(world.orgId, customer);
      return { route: `/anfragen/${request.id}` };
    },
    act: async (scope) => {
      const link = scope.getByRole('link', { name: 'Fotos und Angaben ansehen' });
      await expect(link).toBeVisible();
      await link.scrollIntoViewIfNeeded();
    },
  },
  {
    id: 'fall-viele-fotos',
    ...screen,
    destination: manyPhotos,
    act: async (page) => expect(page.getByRole('img')).toHaveCount(3),
  },
  {
    // The names and the check results under the photos, which the first screen height cuts off.
    id: 'fall-viele-fotos-unten',
    ...screen,
    destination: manyPhotos,
    act: async (page) => {
      await expect(page.getByRole('img')).toHaveCount(3);
      await expect(page.getByText('MW 320 Plus', { exact: true })).toBeVisible();
      const lastCheck = page.getByText('F.28', { exact: true });
      await lastCheck.evaluate((element) => element.scrollIntoView({ block: 'center' }));
      await expect(lastCheck).toBeInViewport();
    },
  },
  {
    id: 'fall-foto-fehlt',
    ...screen,
    destination: async (world) => ({
      route: await ensureDrawnCase(
        world,
        'foto-fehlt',
        {
          customer: 'Hausverwaltung Rosengarten und Partner',
          requestNumber: 'ANF-2026-0912',
          details: 'Das Bad im zweiten Stock wird nicht mehr warm.',
          photos: [
            { slot: 'geraet', readability: null },
            { slot: 'typenschild', readability: 'lesbar' },
          ],
        },
        'typenschild',
      ),
    }),
    act: async (page) => expect(page.getByText('Das Foto konnte nicht geladen werden.')).toBeVisible(),
  },
  {
    id: 'fall-ohne-foto-und-text',
    ...screen,
    destination: async (world) => ({
      route: await ensureDrawnCase(world, 'ohne-foto', {
        customer: 'Gisela Pfannkuch',
        requestNumber: 'ANF-2026-0913',
        photos: [],
      }),
    }),
  },
  { id: 'fall-erinnern', ...screen, destination: waiting },
  {
    id: 'fall-umgewandelt',
    ...screen,
    destination: async (world) => ({
      route: await ensureDrawnCase(world, 'umgewandelt', {
        customer: 'Thomas Wiegand',
        requestNumber: 'ANF-2026-0914',
        details: 'Der Heizkörper im Flur bleibt kalt.',
        photos: [{ slot: 'geraet', readability: 'lesbar' }],
        request: {
          outcome: { status: 'umgewandelt', projectId: (await prepareLayoutDetails(world)).projectId },
        },
      }),
    }),
  },
  {
    id: 'fall-geschlossen',
    ...screen,
    destination: async (world) => ({
      route: await ensureDrawnCase(world, 'geschlossen', {
        customer: 'Café am Mühlbach',
        requestNumber: 'ANF-2026-0915',
        details: 'Die Heizung läuft wieder, wir haben nur den Druck nachgefüllt.',
        photos: [{ slot: 'anzeige', readability: 'spiegelt' }],
        request: { outcome: { status: 'geschlossen', reason: 'anderweitig_geloest' } },
      }),
    }),
  },
  {
    id: 'fall-loeschen',
    ...screen,
    role: 'admin',
    destination: manyPhotos,
    view: { kind: 'dialog', opener: 'settings.photo-case-page-delete' },
  },
  {
    id: 'fall-link-loeschen',
    ...screen,
    role: 'admin',
    destination: waiting,
    view: { kind: 'dialog', opener: 'settings.photo-case-page-delete' },
  },
  { id: 'fall-noch-angefordert', ...screen, destination: askedAgain },
  {
    id: 'fall-nachgereicht',
    ...screen,
    destination: answeredAgain,
    act: async (page) => expect(page.getByRole('img')).toHaveCount(2),
  },
  {
    id: 'fall-anfordern',
    ...screen,
    role: 'admin',
    destination: answeredAgain,
    view: { kind: 'dialog', opener: 'settings.photo-case-ask' },
  },
  {
    id: 'fall-anfordern-vorbelegt',
    ...screen,
    role: 'admin',
    destination: askedAgain,
    view: { kind: 'dialog', opener: 'settings.photo-case-ask' },
  },
  {
    id: 'fall-anforderung-zuruecknehmen',
    ...screen,
    role: 'admin',
    destination: askedAgain,
    view: { kind: 'dialog', opener: 'settings.photo-case-withdraw' },
  },
  { id: stateCaptureId('fall', 'loading'), ...screen, destination: manyPhotos, state: 'loading' },
  {
    // A sent case without its Anfrage, which the database never leaves, so its read fails.
    id: stateCaptureId('fall', 'error'),
    ...screen,
    destination: async (world) => ({ route: await photoCaseAddress(world, 'Autohaus Lindner') }),
    view: { kind: 'page', serverError: true },
    state: 'error',
  },
];
