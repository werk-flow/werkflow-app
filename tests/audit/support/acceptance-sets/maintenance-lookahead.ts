import type { Locator } from '@playwright/test';
import { acceptanceSet } from '../acceptance-sets';

// werk-flow/werkflow-planning#679: the organization window, and its absence for lower roles.
acceptanceSet({
  id: 'maintenance-lookahead',
  captures: [
    ...(['admin', 'buero', 'employee'] as const).map((role) => ({
      id: `${role}-settings`,
      role,
      route: '/einstellungen/auftraege-projekte' as const,
      view: { kind: 'page' as const },
      widths: [375, 1280] as const,
      schemes: ['light', 'dark'] as const,
      act: async (scope: Locator) => {
        await scope
          .getByRole('button', {
            name: role === 'admin' ? 'Wartungsvorlauf speichern' : 'Ansicht speichern',
            exact: true,
          })
          .scrollIntoViewIfNeeded();
      },
    })),
    {
      id: 'admin-settings-loading',
      state: 'loading',
      role: 'admin',
      route: '/einstellungen/auftraege-projekte',
      view: { kind: 'page' },
      widths: [375, 1280],
      schemes: ['light', 'dark'],
    },
  ],
  standalone: [],
});
