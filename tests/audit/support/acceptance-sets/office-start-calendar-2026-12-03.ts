import { acceptanceSet } from '../acceptance-sets';

/**
 * werk-flow/werkflow-planning#685 of 2026-12-03: the start page of Admin and
 * Büro opens on the calendar with their tasks beside it; below 1280 px the
 * calendar leads and „Aufgaben“ is one tap away. The images before the change
 * come from the same set on `main`, where the tab capture has no switch to press.
 */

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;

acceptanceSet({
  id: 'office-start-calendar-2026-12-03',
  captures: [
    { id: 'admin-start', role: 'admin', route: '/dashboard', view: { kind: 'page' }, ...both },
    { id: 'buero-start', role: 'buero', route: '/dashboard', view: { kind: 'page' }, ...both },
    {
      id: 'admin-start-aufgaben',
      role: 'admin',
      route: '/dashboard',
      view: { kind: 'tab', value: 'tasks' },
      widths: [375],
      schemes: ['light', 'dark'],
    },
    {
      id: 'admin-start-loading',
      role: 'admin',
      route: '/dashboard',
      view: { kind: 'page' },
      state: 'loading',
      ...both,
    },
    {
      id: 'admin-start-error',
      role: 'admin',
      route: '/dashboard',
      view: { kind: 'page' },
      state: 'error',
      widths: [1280],
      schemes: ['light', 'dark'],
    },
    // On a phone the tasks' failure and its retry show on the „Aufgaben“ pane.
    {
      id: 'admin-start-aufgaben-error',
      role: 'admin',
      route: '/dashboard',
      view: { kind: 'tab', value: 'tasks' },
      state: 'error',
      widths: [375],
      schemes: ['light', 'dark'],
    },
  ],
  standalone: [],
});
