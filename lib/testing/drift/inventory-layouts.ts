import type { Layout } from './layouts';

const inside = { main: ['next'] } as const;
const next = ['kind-icon', 'button'] as const;

/** A record without a wide side: its lines stand below the next step, beside the facts from the tablet on. */
const record = (main: readonly string[], phone: readonly string[] = main) =>
  ({
    pattern: 'record-page',
    375: { rows: ['header', 'main', 'facts'], inside, components: { next, main: phone } },
    1280: { rows: ['header', ['facts', 'main']], inside, components: { next, main } },
  }) as const satisfies Layout;

const order = record([], ['list-row']);

export const INVENTORY_LAYOUTS = {
  'buero-bestellung': {
    ...order,
    1920: { rows: ['header', ['facts', 'main', 'side']], inside, components: { next } },
  },
  'buero-warenkorb': record(['list-row', 'field']),
  'buero-zaehlung': record(['list-row', 'field', 'input']),
} as const satisfies Record<string, Layout>;
