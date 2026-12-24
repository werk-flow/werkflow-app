import type { Layout } from './layouts';

// The settings screens' picked layouts (#848, "No drift", rule 5); lib/testing/drift/layouts.ts holds them with
// the rest. A page of forms that each save on their own keeps every button inside `fields`, below its own form.

export const SETTINGS_LAYOUTS = {
  'admin-einstellungen-auftraege': {
    pattern: 'form',
    375: { rows: ['header', 'fields'], components: { fields: ['form-group-actions', 'checkbox', 'input'] } },
    1280: { rows: ['header', 'fields'], components: { fields: ['form-group-actions', 'checkbox', 'input'] } },
  },
  'admin-einstellungen-organisation': {
    pattern: 'form',
    375: { rows: ['header', 'fields'], components: { fields: ['form-group-actions', 'checkbox', 'input'] } },
    1280: { rows: ['header', 'fields'], components: { fields: ['form-group-actions', 'checkbox', 'input'] } },
  },
} as const satisfies Record<string, Layout>;
