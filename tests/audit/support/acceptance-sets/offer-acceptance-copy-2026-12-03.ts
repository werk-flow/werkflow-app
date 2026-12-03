import { randomUUID } from 'node:crypto';
import { expect, type Locator } from '@playwright/test';
import { seedDecidedOffer } from '../../../golden/support/db/offer-decisions';
import { createAdminClient } from '../../../golden/support/db/shared';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import { surfaceFixture } from '../surface-fixtures';

// werk-flow/werkflow-planning#663. Each state owns its offer, name and number.
// The unfilled dialog and the accepted offer without a file show the prior flow.
const FILE = 'Annahme Birkenbogen.pdf';

function destination(attached: boolean, accepted: boolean) {
  return async (world: TestWorld) => {
    const title = `Wärmepumpe Birkenbogen ${accepted ? (attached ? 'mit Beleg' : 'ohne Beleg') : 'Annahme'}`;
    const offerId = await surfaceFixture(world, `acceptance-copy.${accepted}.${attached}`, async () => {
      const id = await seedDecidedOffer(world, title, accepted && !attached ? 'angenommen' : 'offen');
      if (accepted && attached) {
        const documentId = randomUUID();
        await createAdminClient()
          .rpc('accept_offer_with_document', {
            p_actor_id: world.users.buero.id,
            p_organization_id: world.orgId,
            p_offer_id: id,
            p_expected_version: 2,
            p_attempt_key: randomUUID(),
            p_revision: 1,
            p_accepted_by_name: 'Erika Musterfrau',
            p_accepted_on: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }),
            p_channel: 'unterschrift',
            p_note: 'Unterschriebenes Angebot zurückerhalten.',
            p_chosen_options: [],
            p_totals: { netCents: 1_338_600, taxCents: 254_334, grossCents: 1_592_934 },
            p_document: {
              documentId,
              storagePath: `${world.orgId}/${documentId}/${FILE}`,
              fileName: FILE,
              mimeType: 'application/pdf',
              sizeBytes: 2048,
            },
          })
          .throwOnError();
      }
      return id;
    });
    return { route: `/angebote/${offerId}`, heading: `${title} ${world.runId}` };
  };
}

async function selectCopy(scope: Locator): Promise<void> {
  await scope.getByRole('textbox', { name: 'Angenommen von' }).fill('Erika Musterfrau');
  await scope.getByRole('combobox', { name: 'Angenommen per' }).click();
  await scope.page().getByRole('option', { name: 'Unterschriebenes Angebot', exact: true }).click();
  const chooser = scope.page().waitForEvent('filechooser');
  await scope.getByRole('button', { name: /Datei auswählen$/ }).click();
  await (
    await chooser
  ).setFiles({
    name: FILE,
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7 synthetic acceptance'),
  });
  await expect(scope.getByText(FILE, { exact: true })).toBeVisible();
}

function captures(role: 'admin' | 'buero'): SetCapture[] {
  const common = {
    role,
    route: '/angebote/[offerId]',
    widths: [1280, 375],
    schemes: ['light', 'dark'],
  } as const;
  return [
    {
      ...common,
      id: `${role}-dialog-ohne-datei`,
      destination: destination(false, false),
      view: { kind: 'dialog', opener: 'commercial.offer-acceptance' },
    },
    {
      ...common,
      id: `${role}-dialog-mit-datei`,
      destination: destination(false, false),
      view: { kind: 'dialog', opener: 'commercial.offer-acceptance' },
      act: selectCopy,
    },
    {
      ...common,
      id: `${role}-angenommen-ohne-datei`,
      destination: destination(false, true),
      view: { kind: 'page' },
      reveal: 'Auftragsumfang',
    },
    {
      ...common,
      id: `${role}-angenommen-mit-datei`,
      destination: destination(true, true),
      view: { kind: 'page' },
      reveal: 'Beleg der Annahme: ' + FILE,
    },
  ];
}

acceptanceSet({
  id: 'offer-acceptance-copy-2026-12-03',
  captures: [...captures('admin'), ...captures('buero')],
  standalone: [],
});
