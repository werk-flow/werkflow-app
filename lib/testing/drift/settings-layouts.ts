import type { Layout } from './layouts';

// The settings screens' picked layouts (#848, "No drift", rule 5); lib/testing/drift/layouts.ts holds them with
// the rest. A page of forms that each save on their own keeps every button inside `fields`, below its own form.

const PROFILE = {
  pattern: 'form',
  375: { rows: ['header', 'fields'], components: { fields: ['avatar', 'form-group-actions', 'input'] } },
  1280: { rows: ['header', 'fields'], components: { fields: ['avatar', 'form-group-actions', 'input'] } },
} as const satisfies Layout;

export const SETTINGS_LAYOUTS = {
  'admin-profil': PROFILE,
  'employee-profil': PROFILE,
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
  'admin-einstellungen-dokumente': {
    pattern: 'form',
    375: { rows: ['header', 'fields'], components: { fields: ['form-group-actions', 'input', 'textarea'] } },
    1280: { rows: ['header', 'fields'], components: { fields: ['form-group-actions', 'input', 'textarea'] } },
  },
  'admin-einstellungen-rechnungen': {
    pattern: 'form',
    375: { rows: ['header', 'fields'], components: { fields: ['form-group-actions', 'checkbox', 'input'] } },
    1280: { rows: ['header', 'fields'], components: { fields: ['form-group-actions', 'checkbox', 'input'] } },
  },
  'admin-einstellungen-zeiterfassung': {
    pattern: 'form',
    375: { rows: ['header', 'fields'], components: { fields: ['form-group-actions', 'checkbox', 'input'] } },
    1280: { rows: ['header', 'fields'], components: { fields: ['form-group-actions', 'checkbox', 'input'] } },
  },
  // An export's rows, and only the start is a form.
  'admin-einstellungen-datenexport': {
    pattern: 'form',
    375: {
      rows: ['header', 'fields'],
      components: { fields: ['form-group-actions', 'list-row', 'badge', 'separator'] },
    },
    1280: {
      rows: ['header', 'fields'],
      components: { fields: ['form-group-actions', 'list-row', 'badge', 'separator'] },
    },
  },
  // Rows without a preview, a search or tabs. Only Admin has „Vorlage“.
  'admin-einstellungen-mitarbeiter': {
    pattern: 'list-page',
    375: {
      rows: ['header', 'results', 'primary'],
      docked: ['primary'],
      components: { results: ['list-row', 'badge', 'separator'], primary: ['button'] },
    },
    1280: {
      rows: ['header', 'results'],
      inside: { header: ['primary'] },
      components: { results: ['list-row', 'badge', 'separator'], primary: ['button'] },
    },
  },
} as const satisfies Record<string, Layout>;
