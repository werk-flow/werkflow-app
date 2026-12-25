import { expect, type Locator } from '@playwright/test';
import { releaseAutomations } from '../../../golden/support/db/photo-cases';
import { stateCaptureId } from '../acceptance-state-plan';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import { ensurePhotoCases } from '../photo-case-fixtures';

const screen = {
  role: 'admin',
  route: '/automationen',
  widths: [1280, 375],
  schemes: ['light', 'dark'],
} as const;
const filled = {
  ...screen,
  destination: async (world) => {
    await ensurePhotoCases(world);
    return { route: '/automationen' };
  },
} as const satisfies Partial<SetCapture>;

/** Presses „Link erstellen“ without a name: the field is marked and takes the focus. */
async function refuseEmpty(scope: Locator): Promise<void> {
  await scope.getByRole('button', { name: 'Link erstellen', exact: true }).click();
  await expect(scope.getByText('Bitte gib einen Namen ein.')).toBeVisible();
}

/** Shows the last stage, which the address names. */
const lastStage = {
  ...filled,
  destination: async (world) => {
    await ensurePhotoCases(world);
    return { route: '/automationen?schritt=bereit' };
  },
} as const satisfies Partial<SetCapture>;

// werk-flow/werkflow-planning#1276: „Automationen“ with its chart, a stage's customers and the photo link. The page
// reads on the server, so its failed read is the server render's region error, which no browser capture can force.
acceptanceSet({
  id: 'automationen-2026-12-25',
  captures: [
    { id: 'admin-automationen', ...filled, view: { kind: 'page' } },
    { id: 'buero-automationen-bereit', ...lastStage, role: 'buero', view: { kind: 'page' } },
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
    { id: 'admin-kunde-loeschen', ...filled, view: { kind: 'dialog', opener: 'settings.photo-case-delete' } },
  ],
  standalone: [],
});
