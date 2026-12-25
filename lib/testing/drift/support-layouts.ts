import type { Layout } from './layouts';

// The support screens' picked layouts (werk-flow/werkflow-planning#848, "No drift", rule 5); lib/testing/drift/layouts.ts holds them with the rest.

/** The report's record opens with its triage form, the page's one filled button. */
const triage = {
  inside: { main: ['next'] },
  nested: {
    next: {
      pattern: 'form',
      rows: ['fields', 'actions'],
      components: { fields: ['field', 'textarea'], actions: ['button'] },
    },
  },
  components: { header: ['button'] },
} as const;

export const SUPPORT_LAYOUTS = {
  'support-meldung': {
    pattern: 'record-page',
    375: { rows: ['header', 'main', 'facts'], ...triage },
    1280: { rows: ['header', ['facts', 'main']], ...triage },
  },
} as const satisfies Readonly<Record<string, Layout>>;
