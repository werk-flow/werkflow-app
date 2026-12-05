import { expect, type Locator } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { seedInstallationOfferDraft, seedOfferCustomer } from '../../../golden/support/db/offer-journeys';
import { createAdminClient } from '../../../golden/support/db/shared';
import { textBlockPicker } from '../../../golden/support/steps/angebote';
import { confirmed, escapeRegExp } from '../../../golden/support/steps/shared';
import type { TestWorld } from '../../../golden/support/world';
import { stateCaptureId } from '../acceptance-state-plan';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

const OPENING = 'Einleitung Wartung';
const DESCRIPTION = 'Wartung Gas-Brennwert';

/** Haustechnik Sonnenberg's three Textbausteine, named after this world's run. */
async function seedTextBlocks(world: TestWorld): Promise<void> {
  await surfaceFixture(world, 'acceptance.textbausteine', async () => {
    const admin = createAdminClient();
    const blocks = [
      [
        'einleitung',
        OPENING,
        'vielen Dank für Ihre Anfrage. Gern bieten wir Ihnen die jährliche Wartung Ihrer Gas-Brennwertheizung an.',
      ],
      [
        'schluss',
        'Schluss Standard',
        'Wir freuen uns auf Ihren Auftrag. Bei Fragen erreichen Sie uns werktags von 7 bis 16 Uhr.',
      ],
      [
        'position',
        DESCRIPTION,
        'Brenner reinigen, Abgaswerte messen und protokollieren, Dichtungen prüfen, Funktionsprüfung aller Sicherheitseinrichtungen.',
      ],
    ] as const;
    for (const [kind, name, body] of blocks) {
      await admin
        .rpc(
          'save_offer_text_block',
          rpcArgs('save_offer_text_block', {
            p_actor_id: world.users.admin.id,
            p_organization_id: world.orgId,
            p_text_block_id: null,
            p_expected_version: 0,
            p_attempt_key: randomUUID(),
            p_kind: kind,
            p_name: `${name} ${world.runId}`,
            p_body: body,
          }),
        )
        .throwOnError();
    }
    return 'seeded';
  });
}

const textBlockList = async (world: TestWorld): Promise<SurfaceDestination> => {
  await seedTextBlocks(world);
  return { route: '/angebote/textbausteine' };
};

const draftOffer = async (world: TestWorld): Promise<SurfaceDestination> => {
  await seedTextBlocks(world);
  const offerId = await surfaceFixture(world, 'acceptance.textbausteine-offer', async () =>
    seedInstallationOfferDraft(
      world,
      'Wartung Lindenhof',
      await seedOfferCustomer(world, 'Hausverwaltung Lindenhof GmbH'),
    ),
  );
  return { route: `/angebote/${offerId}` };
};

/**
 * Picks the Textbaustein for `field` once, for the first width, and waits
 * until the field shows its copied text in the middle of the screen.
 */
function insertTextBlock(
  field: 'Einleitung' | 'Beschreibung von Position 1.1',
  name: string,
  copied: RegExp,
) {
  return async (scope: Locator, world: TestWorld): Promise<void> => {
    const page = scope.page();
    const target =
      field === 'Einleitung'
        ? scope.getByRole('textbox', { name: 'Einleitung', exact: true })
        : confirmed(scope.getByRole('listitem', { name: 'Position 1.1', exact: true })).getByRole('textbox', {
            name: 'Beschreibung',
            exact: true,
          });
    // The picker copies the text and shows no choice afterwards: the field's text is the outcome.
    if (!copied.test(await target.inputValue())) {
      await textBlockPicker(page, field).click();
      const listbox = page.getByRole('listbox').filter({ visible: true }).first();
      await listbox.locator('..').getByRole('textbox').fill(`${name} ${world.runId}`);
      await listbox.getByRole('option', { name: new RegExp(escapeRegExp(`${name} ${world.runId}`)) }).click();
    }
    await expect(target).toHaveValue(copied);
    await target.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  };
}

/** Presses „Textbaustein anlegen“ with empty fields: both are marked and the name takes the focus. */
async function refuseEmpty(scope: Locator): Promise<void> {
  await scope.getByRole('button', { name: 'Textbaustein anlegen', exact: true }).click();
  await expect(scope.getByText('Gib dem Textbaustein einen Namen.')).toBeVisible();
  await expect(scope.getByRole('textbox', { name: 'Name', exact: false })).toBeFocused();
}

/**
 * werk-flow/werkflow-planning#741 of 2026-12-04: „Angebote“ → „Textbausteine“
 * empty, filled and loading, its dialog with the refused empty fields, and
 * „Textbaustein einfügen“ beside the Einleitung of „Bearbeiten“ and beside a
 * Position's Beschreibung, for Admin and Büro. The list reads with the page,
 * so its failed read is the server render's RegionLoadError, which no browser
 * capture can force (acceptance-state-plan.ts). A field worker reaches
 * neither page (lib/testing/fixtures/leistungen-page-access.ts). The editor
 * and the header dialog before this change: the set
 * textbausteine-before-2026-12-04 of the PR's base.
 */
function roleCaptures(role: 'admin' | 'buero'): SetCapture[] {
  const screen = { role, widths: [1280, 375], schemes: ['light', 'dark'] } as const;
  const list = { ...screen, route: '/angebote/textbausteine', destination: textBlockList } as const;
  const offer = { ...screen, route: '/angebote/[offerId]', destination: draftOffer } as const;
  return [
    { id: `${role}-textbausteine`, ...list, view: { kind: 'page' } },
    {
      id: stateCaptureId(`${role}-textbausteine`, 'loading'),
      ...list,
      view: { kind: 'page' },
      state: 'loading',
    },
    {
      id: `${role}-textbaustein-dialog-leer`,
      ...list,
      view: { kind: 'dialog', opener: 'commercial.textbaustein' },
      act: refuseEmpty,
    },
    {
      id: `${role}-angebotskopf-einleitung`,
      ...offer,
      view: { kind: 'dialog', opener: 'commercial.offer-header' },
      act: insertTextBlock('Einleitung', OPENING, /Gern bieten wir Ihnen die jährliche Wartung/),
    },
    {
      id: `${role}-position-beschreibung`,
      ...offer,
      view: { kind: 'page' },
      act: insertTextBlock(
        'Beschreibung von Position 1.1',
        DESCRIPTION,
        /Brenner reinigen, Abgaswerte messen/,
      ),
    },
  ];
}

acceptanceSet({
  id: 'textbausteine-2026-12-04',
  captures: [
    {
      id: 'admin-textbausteine-leer',
      role: 'admin',
      route: '/angebote/textbausteine',
      widths: [1280, 375],
      schemes: ['light', 'dark'],
      view: { kind: 'page' },
      session: 'outsider',
    },
    ...roleCaptures('admin'),
    ...roleCaptures('buero'),
  ],
  standalone: [],
});
