import { expect, type Locator } from '@playwright/test';
import { kiOrganizationFor, kiThreadWithApproval } from '../../../golden/support/db/ki';
import { dismissDialog } from '../../../golden/support/steps/interaction';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet } from '../acceptance-sets';

/**
 * werk-flow/werkflow-planning#862 of 2026-12-20: the person's own chats with WerkFlow KI found by a
 * word of their messages. On the desktop „Chats durchsuchen“ beside the column's heading searches
 * only the chats; on the phone the header's „Suchen“ shows them as a group, and a tapped hit opens
 * its chat. A search without a hit says why and what next.
 */
const search = (query: string, shows: (dialog: Locator) => Locator) => async (scope: Locator) => {
  const page = scope.page();
  // Each width reuses the page, where the wider width's search still stands open.
  const open = page.getByRole('dialog');
  if ((await open.count()) > 0) await dismissDialog(open);
  const phone = (page.viewportSize()?.width ?? 0) < 768;
  await page.getByRole('button', { name: phone ? 'Suchen' : 'Chats durchsuchen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: phone ? 'Suchen' : 'Chats durchsuchen', exact: true });
  await dialog.getByRole('textbox', { name: 'Suchbegriff', exact: true }).fill(query);
  await expect(shows(dialog)).toBeVisible();
  return shows(dialog);
};

const FOUND = 'Frau Berger hat angerufen';
const foundChat = (dialog: Locator) =>
  dialog
    .getByRole('region', { name: 'Chats mit WerkFlow KI', exact: true })
    .getByRole('link', { name: new RegExp(FOUND) })
    .first();

const base = {
  role: 'buero',
  route: '/ki',
  view: { kind: 'page' },
  account: async (world: TestWorld) => {
    const ki = await kiOrganizationFor(world);
    return { user: ki.users.buero, organizationId: ki.organizationId };
  },
  // Seeds the chat whose message holds the word, „Frau Berger hat angerufen, ihre Heizung im Keller …“, and
  // opens the start: on the phone an open chat's header carries no „Suchen“.
  destination: async (world: TestWorld) => {
    await kiThreadWithApproval(world, 'pending');
    return { route: '/ki' };
  },
  widths: [1280, 375],
  schemes: ['light', 'dark'],
} as const;

acceptanceSet({
  id: 'ki-chat-search-2026-12-20',
  captures: [
    {
      ...base,
      id: 'buero-chat-gefunden',
      act: async (scope: Locator) => {
        await search('Keller', foundChat)(scope);
      },
    },
    {
      ...base,
      id: 'buero-chat-geoeffnet',
      // The phone's search covers the screen, so the opened chat is a capture of its own.
      widths: [375],
      act: async (scope: Locator) => {
        await (await search('Keller', foundChat)(scope)).click();
        const page = scope.page();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(page.getByRole('heading', { level: 1, name: FOUND, exact: true })).toBeVisible();
      },
    },
    {
      ...base,
      id: 'buero-chat-kein-treffer',
      act: async (scope: Locator) => {
        await search('Fliesenspiegel', (dialog) =>
          dialog.getByText('Keine Treffer gefunden', { exact: true }),
        )(scope);
      },
    },
  ],
  standalone: [],
});
