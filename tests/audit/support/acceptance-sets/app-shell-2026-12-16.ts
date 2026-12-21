import { showOrganizationSwitcher } from '../../../golden/support/steps/organization';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';

// werk-flow/werkflow-planning#857: the shell every page repeats, for each role.
const screen = { widths: [375, 1280], schemes: ['light', 'dark'] } as const;

function captures(role: 'admin' | 'buero' | 'employee'): SetCapture[] {
  return [
    { id: `${role}-start`, role, route: '/dashboard', view: { kind: 'page' }, ...screen },
    { id: `${role}-list`, role, route: '/auftraege', view: { kind: 'page' }, ...screen },
    { id: `${role}-record`, role, route: '/auftraege/[jobNumber]', view: { kind: 'page' }, ...screen },
  ];
}

acceptanceSet({
  id: 'app-shell-2026-12-16',
  captures: [
    ...captures('admin'),
    ...captures('buero'),
    ...captures('employee'),
    {
      id: 'admin-calendar',
      role: 'admin',
      route: '/kalender',
      view: { kind: 'page' },
      widths: [375],
      schemes: ['light', 'dark'],
    },
    {
      id: 'employee-menu',
      role: 'employee',
      route: '/aufgaben',
      view: { kind: 'page' },
      widths: [375],
      schemes: ['light', 'dark'],
      act: async (scope) => showOrganizationSwitcher(scope.page()),
    },
    {
      id: 'admin-menu',
      role: 'admin',
      route: '/aufgaben',
      view: { kind: 'page' },
      widths: [375],
      schemes: ['light', 'dark'],
      act: async (scope) => showOrganizationSwitcher(scope.page()),
    },
  ],
  standalone: [],
});
