// WerkFlow KI's offer tools over the in-memory database (werk-flow/werkflow-planning#541):
// the offer, Leistung and price functions answer from the world's tables by
// organization, as their SQL does, and save_ai_offer_draft keeps the order of
// checks of supabase/migrations/20271204100000_record_where_a_ki_draft_came_from.sql
// and save_offer_content: the author's thread, the offer of the organization,
// a repeat under its attempt key, the state and the expected version
// (supabase/tests/ai_drafts.sql proves the SQL).
import { z } from '@/lib/zod';
import { tableRows, ORGANIZATION_A, ORGANIZATION_B } from './action-boundary-world';
import type { AiTurnWorld } from './ai-turn-world';

type Row = Record<string, unknown>;

const rowSchema = z.record(z.string(), z.unknown());
const sectionsSchema = z.array(z.object({ title: z.string(), positions: z.array(rowSchema) }));
const sourceRefSchema = z.object({ kind: z.string(), id: z.string() }).nullable();

export const OFFER_IDS = {
  offer: '38000000-0000-4000-8000-000000000001',
  foreignOffer: '38000000-0000-4000-8000-000000000002',
  leistung: '38100000-0000-4000-8000-000000000001',
  foreignLeistung: '38100000-0000-4000-8000-000000000002',
  client: '34000000-0000-4000-8000-000000000001',
} as const;

/** The Leistung's price today: the only price a drafted Position of it may carry. */
export const LEISTUNG_PRICE_CENTS = 6_850;

const party = (id: string, name: string) => ({ id, name });

/** A Position as get_offer answers it. */
const storedFree = (name: string, unitPriceCents: number): Row => ({
  kind: 'free',
  name,
  description: '',
  positionType: { kind: 'normal' },
  quantity: '1',
  unit: 'piece',
  unitPriceCents,
  priceQuantity: 1,
  taxRateBasisPoints: 1900,
  source: null,
});

const offer = (id: string, organizationId: string, number: string, title: string): Row => ({
  id,
  organization_id: organizationId,
  offerNumber: number,
  title,
  status: 'entwurf',
  version: 1,
  contentVersion: 1,
  validUntil: '2037-12-31',
  openingText: '',
  closingText: '',
  skontoTiers: [],
  client: party(OFFER_IDS.client, 'Müller Haustechnik'),
  site: null,
  contact: null,
  recipient: { ...party(OFFER_IDS.client, 'Müller Haustechnik'), address: null, isDefault: true },
  owner: null,
  work: null,
  sections: [{ title: 'Heizung', positions: [storedFree('Bestandsposition', 12_000)] }],
});

const leistung = (id: string, organizationId: string, number: string, name: string): Row => ({
  id,
  organization_id: organizationId,
  leistung_number: number,
  name,
  description: 'Demontage und Montage',
  kind: 'arbeit',
  unit: 'piece',
  tax_rate_basis_points: 1900,
  archived_at: null,
});

/** Seeds an offer and a Leistung in each organization; `title` poisons the caller's offer for an injection case. */
export function seedOfferTables(world: AiTurnWorld, title = 'Heizung erneuern'): void {
  Object.assign(world.tables, {
    offers: [
      offer(OFFER_IDS.offer, ORGANIZATION_A, 'AN-2026-0042', title),
      offer(OFFER_IDS.foreignOffer, ORGANIZATION_B, 'AN-2026-0042', 'Fremdes Angebot'),
    ],
    leistungen: [
      leistung(OFFER_IDS.leistung, ORGANIZATION_A, 'L-7', 'Heizkörper tauschen'),
      leistung(OFFER_IDS.foreignLeistung, ORGANIZATION_B, 'L-7', 'Heizkörper Fremdfirma'),
    ],
    offer_events: [],
    ai_drafts: [],
  });
}

const offerOf = (world: AiTurnWorld, args: Row): Row | undefined =>
  tableRows(world, 'offers').find(
    (row) => row.organization_id === args.p_organization_id && row.id === args.p_offer_id,
  );

/** get_offer: the header and content without costs. */
function storedOffer(row: Row): Row {
  return Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'organization_id'));
}

/** get_offer_with_revisions: the offer with a cost, price source and Paket per Position. */
function offerWithCosts(row: Row): Row {
  const sections = sectionsSchema.parse(row.sections);
  const each = (value: (position: Row) => unknown) =>
    sections.map((section) =>
      section.positions.map((position) => (position.kind === 'free' ? value(position) : null)),
    );
  return {
    offer: {
      offer: storedOffer(row),
      costs: each(() => null),
      priceSources: each(() => ({ kind: 'manuell', condition: null })),
      packageSources: each(() => null),
    },
    revisions: [],
    decisions: { acceptances: [], closing: null },
  };
}

function leistungPage(world: AiTurnWorld, args: Row): Row {
  const search = String(args.p_search).toLowerCase();
  const rows = tableRows(world, 'leistungen').filter(
    (row) =>
      row.organization_id === args.p_organization_id && String(row.name).toLowerCase().includes(search),
  );
  return {
    total: rows.length,
    hasAny: rows.length > 0,
    rows: rows.map((row) => ({
      id: row.id,
      leistungNumber: row.leistung_number,
      name: row.name,
      description: row.description,
      kind: row.kind,
      unit: row.unit,
      taxRateBasisPoints: row.tax_rate_basis_points,
      archivedAt: null,
      priceVersionId: '38200000-0000-4000-8000-000000000001',
      nextValidFrom: null,
      versions: [
        {
          id: '38200000-0000-4000-8000-000000000001',
          validFrom: '2026-01-01',
          salePriceCents: LEISTUNG_PRICE_CENTS,
          costRateCents: 4_000,
          recordedAt: '2026-01-01T08:00:00.000Z',
        },
      ],
    })),
  };
}

const leistungPrices = (world: AiTurnWorld, args: Row): Row[] =>
  tableRows(world, 'leistungen')
    .filter(
      (row) =>
        row.organization_id === args.p_organization_id &&
        z.array(z.unknown()).parse(args.p_leistung_ids).includes(row.id),
    )
    .map((row) => ({
      leistung_id: row.id,
      unit: row.unit,
      tax_rate_basis_points: row.tax_rate_basis_points,
      price_version_id: '38200000-0000-4000-8000-000000000001',
      valid_from: '2026-01-01',
      sale_price_cents: LEISTUNG_PRICE_CENTS,
      cost_rate_cents: 4_000,
    }));

const refusal = (message: string) => ({ data: null, error: { code: 'P0001', message } });

/** A saved Position as get_offer answers it: the source with its number and name, no cost or price source. */
function storedPosition(world: AiTurnWorld, position: Row): Row {
  if (position.kind !== 'free') return position;
  // The cost, price source and Paket stay beside the content, never in what get_offer answers.
  const values = Object.fromEntries(
    Object.entries(position).filter(
      ([key]) => !['purchaseCost', 'priceSource', 'packageSource'].includes(key),
    ),
  );
  const source = sourceRefSchema.parse(values.source);
  const entry = source && tableRows(world, 'leistungen').find((row) => row.id === source.id);
  return {
    ...values,
    source: source && {
      ...source,
      number: entry?.leistung_number ?? null,
      name: entry?.name ?? '',
      archived: false,
    },
  };
}

/** save_ai_offer_draft over save_offer_content's checks; it records the draft beside the content. */
function saveAiOfferDraft(world: AiTurnWorld, args: Row) {
  const thread = tableRows(world, 'ai_threads').find(
    (row) =>
      row.id === args.p_thread_id &&
      row.organization_id === args.p_organization_id &&
      row.user_id === args.p_actor_id,
  );
  if (!thread) return refusal('ai_thread_not_found');
  const row = offerOf(world, args);
  if (!row) return refusal('offer_not_found');
  const replayed = tableRows(world, 'offer_events').find(
    (event) => event.attempt_key === args.p_attempt_key && event.offer_id === row.id,
  );
  if (replayed) return { data: { contentVersion: replayed.content_version, updatedAt: 'now' }, error: null };
  if (row.status !== 'entwurf') return refusal('offer_not_editable');
  if (row.contentVersion !== args.p_expected_content_version) return refusal('offer_changed');
  const contentVersion = Number(row.contentVersion) + 1;
  const sections = sectionsSchema.parse(args.p_sections);
  Object.assign(row, {
    contentVersion,
    sections: sections.map((section) => ({
      title: section.title,
      positions: section.positions.map((position) => storedPosition(world, position)),
    })),
    saved_sections: sections,
  });
  tableRows(world, 'offer_events').push({
    offer_id: row.id,
    attempt_key: args.p_attempt_key,
    content_version: contentVersion,
  });
  tableRows(world, 'ai_drafts').push({
    organization_id: args.p_organization_id,
    object_type: 'offer',
    object_id: row.id,
    object_version: contentVersion,
    user_id: args.p_actor_id,
    thread_id: args.p_thread_id,
    item_key: args.p_item_key,
  });
  return { data: { contentVersion, updatedAt: 'now' }, error: null };
}

/** The offer functions; null for a function another part of the world answers. */
export function offerAnswer(
  world: AiTurnWorld,
  name: string,
  args: Row,
): { data: unknown; error: { code: string; message: string } | null } | null {
  if (name === 'get_offer') {
    const row = offerOf(world, args);
    return { data: row ? storedOffer(row) : null, error: null };
  }
  if (name === 'get_offer_with_revisions') {
    const row = offerOf(world, args);
    return { data: row ? offerWithCosts(row) : { offer: null, revisions: [], decisions: null }, error: null };
  }
  if (name === 'list_offer_page') {
    const rows = tableRows(world, 'offers').filter(
      (row) => row.organization_id === args.p_organization_id && row.offerNumber === args.p_search,
    );
    const entries = rows.map((row) => ({
      id: row.id,
      offerNumber: row.offerNumber,
      title: row.title,
      status: row.status,
      clientId: OFFER_IDS.client,
      clientName: 'Müller Haustechnik',
      recipientName: null,
      validUntil: row.validUntil,
    }));
    return { data: { total: entries.length, hasAny: entries.length > 0, rows: entries }, error: null };
  }
  if (name === 'list_leistung_page') return { data: leistungPage(world, args), error: null };
  if (name === 'leistung_prices_on_day') return { data: leistungPrices(world, args), error: null };
  // No customer of the world has a condition: the list price applies.
  if (name === 'get_offer_price_condition')
    return { data: offerOf(world, args) ? { condition: null } : null, error: null };
  if (name === 'save_ai_offer_draft') return saveAiOfferDraft(world, args);
  return null;
}
