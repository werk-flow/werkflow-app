import type { Layout } from './layouts';

const creation = {
  rows: ['header', 'body'],
  nested: {
    body: {
      pattern: 'form',
      rows: ['fields', 'actions'],
      docked: ['actions'],
      components: { fields: ['field', 'input', 'textarea'], actions: ['dialog-footer', 'button'] },
    },
  },
} as const;

export const DIALOG_LAYOUTS = {
  'dialog-auftrag-erstellen': { pattern: 'dialog', scope: 'layer', 375: creation, 1280: creation },
} as const satisfies Record<string, Layout>;
