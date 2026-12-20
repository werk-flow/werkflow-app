import { expect, type Locator } from '@playwright/test';
import { kiOrganizationFor, kiThreadWithApproval } from '../../../golden/support/db/ki';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet } from '../acceptance-sets';

/**
 * werk-flow/werkflow-planning#862 of 2026-12-20: the person's own chats with WerkFlow KI found by a
 * word of their messages. On the desktop „Chats durchsuchen“ beside the column's heading searches
 * only the chats; on the phone the header's „Suchen“ shows them as a group. A search without a hit
 * says why and what next.
 */
const search = (query: string, shows: (dialog: Locator) => Locator) => async (scope: Locator) => {
  const page = scope.page();
  const phone = (page.viewportSize()?.width ?? 0) < 768;
  await page.getByRole('button', { name: phone ? 'Suchen' : 'Chats durchsuchen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: phone ? 'Suchen' : 'Chats durchsuchen', exact: true });
  await dialog.getByRole('textbox', { name: 'Suchbegriff', exact: true }).fill(query);
  await expect(shows(dialog)).toBeVisible();
};

const base = {
  role: 'buero',
  route: '/ki',
  view: { kind: 'page' },
  account: async (world: TestWorld) => {
    const ki = await kiOrganizationFor(world);
    return { user: ki.users.buero, organizationId: ki.organizationId };
  },
  // The seeded chat whose message holds the word: „Frau Berger hat angerufen, ihre Heizung im Keller …“.
  destination: (world: TestWorld) => kiThreadWithApproval(world, 'pending'),
  widths: [1280, 375],
  schemes: ['light', 'dark'],
} as const;

acceptanceSet({
  id: 'ki-chat-search-2026-12-20',
  captures: [
    {
      ...base,
      id: 'buero-chat-gefunden',
      act: search('Keller', (dialog) =>
        dialog
          .getByRole('region', { name: 'Chats mit WerkFlow KI', exact: true })
          .getByRole('link', { name: /Frau Berger hat angerufen/ })
          .first(),
      ),
    },
    {
      ...base,
      id: 'buero-chat-kein-treffer',
      act: search('Fliesenspiegel', (dialog) => dialog.getByText('Keine Treffer gefunden', { exact: true })),
    },
  ],
  standalone: [],
});
