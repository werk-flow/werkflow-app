import { expect, type Locator } from '@playwright/test';
import { kiCapturedAnfrage, kiOrganizationFor, kiThreadWithApproval } from '../../../golden/support/db/ki';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet } from '../acceptance-sets';

/**
 * werk-flow/werkflow-planning#536 of 2026-12-02: WerkFlow KI's card for a
 * proposed Anfrage, waiting in place of the composer, then captured, denied
 * and expired in the thread, the captured Anfrage's history „via WerkFlow KI“,
 * and the waiting change as its author's Aufgaben task and on the office start (part 2).
 */
const card = (state: string) => async (scope: Locator) => {
  await expect(scope.getByRole('region', { name: 'Änderung von WerkFlow KI' })).toBeVisible();
  await expect(scope.getByText(state)).toBeVisible();
};

// The thread of the waiting card a capture seeded, which its task links to.
let waitingThread = '';

/** The KI section holds a task, named after its card, that opens the seeded waiting card's thread. */
async function expectWaitingTask(section: Locator): Promise<void> {
  const tasks = section.getByRole('link', { name: /^Neue Anfrage: Heizung im Keller fällt aus/ });
  await expect(tasks.first()).toBeVisible();
  await expect
    .poll(() => tasks.evaluateAll((links) => links.map((link) => link.getAttribute('href'))))
    .toContain(waitingThread);
}

/** Seeds a waiting card, keeps its thread for the task's link, and opens `route`. */
const waitingCardOn = (route: string) => async (world: TestWorld) => {
  waitingThread = (await kiThreadWithApproval(world, 'pending')).route;
  return { route };
};

const expectStartTask = async (scope: Locator) =>
  expectWaitingTask(scope.getByTestId('office-start-attention-ki-approval-tasks'));

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;
const base = {
  role: 'buero',
  route: '/ki',
  view: { kind: 'page' },
  account: async (world: TestWorld) => {
    const ki = await kiOrganizationFor(world);
    return { user: ki.users.buero, organizationId: ki.organizationId };
  },
  ...both,
} as const;

acceptanceSet({
  id: 'ki-approvals-2026-12-02',
  captures: [
    {
      ...base,
      id: 'buero-karte-wartet',
      destination: (world: TestWorld) => kiThreadWithApproval(world, 'pending'),
      // Since werk-flow/werkflow-planning#862 the waiting card stands below its answer beside the composer,
      // its button worded as what it does; before, it stood in for the composer. The capture takes both.
      act: async (scope: Locator) => {
        const page = scope.page();
        await expect(
          page.getByRole('region', { name: /^(Vorschlag: Anfrage anlegen|Änderung von WerkFlow KI)$/ }),
        ).toBeVisible();
        await expect(page.getByRole('button', { name: /^(Anfrage anlegen|Bestätigen)$/ })).toBeVisible();
      },
    },
    {
      ...base,
      id: 'buero-karte-angelegt',
      destination: (world: TestWorld) => kiThreadWithApproval(world, 'executed'),
      act: card('Angelegt'),
    },
    {
      ...base,
      id: 'buero-karte-abgelehnt',
      destination: (world: TestWorld) => kiThreadWithApproval(world, 'denied'),
      act: card('Abgelehnt'),
    },
    {
      ...base,
      id: 'buero-karte-abgelaufen',
      destination: (world: TestWorld) => kiThreadWithApproval(world, 'expired'),
      act: card('Abgelaufen, nichts angelegt'),
    },
    {
      ...base,
      id: 'buero-aufgaben-ki',
      route: '/aufgaben',
      // The waiting card of the pending capture is also the Büro member's Aufgaben task, linking to its
      // thread. The expired card's seed shows its expiry only on its row; its approval still waits, so
      // it is a task too.
      destination: async (world: TestWorld) => {
        waitingThread = (await kiThreadWithApproval(world, 'pending')).route;
        return { route: '/aufgaben' };
      },
      act: async (scope: Locator) => {
        await expectWaitingTask(scope.getByTestId('attention-ki-approval-tasks'));
      },
    },
    // The office start shows the Aufgaben sections, the waiting change among them: beside the
    // calendar from 1280 px, and on its „Aufgaben“ pane below.
    {
      ...base,
      id: 'buero-start-ki',
      route: '/dashboard',
      widths: [1280],
      destination: waitingCardOn('/dashboard'),
      act: expectStartTask,
    },
    {
      ...base,
      id: 'buero-start-ki-aufgaben',
      route: '/dashboard',
      view: { kind: 'tab', value: 'tasks' },
      widths: [375],
      destination: waitingCardOn('/dashboard'),
      act: expectStartTask,
    },
    {
      ...base,
      id: 'buero-anfrage-via-ki',
      route: '/anfragen/[requestId]',
      destination: kiCapturedAnfrage,
      act: async (scope: Locator) => {
        await expect(scope.getByText('· via WerkFlow KI')).toBeVisible();
      },
    },
  ],
  standalone: [],
});
