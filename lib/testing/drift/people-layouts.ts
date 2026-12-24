import type { Layout } from './layouts';

// The picked layouts of the people and qualification screens (#848, "No drift", rule 5); lib/testing/drift/layouts.ts
// holds them with the rest.

// A person's own qualifications are read only: no tools, tabs, pager, preview or primary at any width.
const wide = { rows: ['header', 'results'], components: { results: ['badge'] } } as const;
const ownQualifications = {
  pattern: 'list-page',
  375: { rows: ['header', 'results'], components: { results: ['list-row', 'badge'] } },
  1280: wide,
  1920: wide,
} as const;

export const PEOPLE_LAYOUTS = {
  'admin-qualifikationen': ownQualifications,
  'employee-qualifikationen': ownQualifications,
} as const satisfies Record<string, Layout>;
