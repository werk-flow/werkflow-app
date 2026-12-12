import { pressKey } from '../../../golden/support/steps/interaction';
import { expect } from '@playwright/test';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';

// werk-flow/werkflow-planning#919: same shared fields and profile card for every role.
const screen = { widths: [375, 1280], schemes: ['light', 'dark'] } as const;
function captures(role: 'admin' | 'buero' | 'employee'): SetCapture[] {
  return [
    {
      id: `${role}-input-focus`,
      role,
      route: '/einstellungen/profil',
      view: { kind: 'page' },
      ...screen,
      act: async (scope) => {
        const input = scope.getByRole('textbox').first();
        await input.click();
        await expect(input).toBeFocused();
      },
    },
    {
      id: `${role}-profile-focus`,
      role,
      route: '/einstellungen/profil',
      view: { kind: 'page' },
      ...screen,
      act: async (scope) => {
        const page = scope.page();
        const width = page.viewportSize()?.width ?? 1280;
        // The current sidebar overflows at 812px; its separate layout fix belongs to the shell work.
        await page.setViewportSize({ width, height: 1100 });
        const profile = page.getByRole('button', { name: 'Kontomenü öffnen' });
        if (
          width < 768 &&
          !(await page.getByRole('button', { name: 'Menü schließen', exact: true }).isVisible())
        )
          await page.getByRole('button', { name: 'Menü öffnen', exact: true }).click();
        await profile.click();
        await pressKey(page, 'Escape', { into: page.getByRole('menu') });
        await expect(profile).toBeFocused();
      },
    },
  ];
}
acceptanceSet({
  id: 'keyboard-focus-2026-12-11',
  captures: [...captures('admin'), ...captures('buero'), ...captures('employee')],
  standalone: [],
});
