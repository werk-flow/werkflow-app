import { SKR03_EXPORT } from './accounting-export';
const id = SKR03_EXPORT.id;
const organization_id = '20000000-0000-4000-8000-00000000000a';
export const target = { organizationId: organization_id, exportId: id, month: '2026-01' };

const link = { organization_id, export_id: id };
export const event = (state: string, actor_name: string | null = null) => ({
  ...link,
  state,
  actor_name,
  reason: state === 'rejected' ? 'Bitte prüfen' : null,
  created_at: SKR03_EXPORT.created_at,
});
export const batch = {
  ...SKR03_EXPORT,
  organization_id,
  replaces_export_id: null,
  state: 'draft',
  events: [event('draft', 'Ada Test')],
  mapping_id: id,
  mapping: { ...SKR03_EXPORT.mapping, id, organization_id, version: 4, fiscal_year_start_month: 1 },
  items: SKR03_EXPORT.items.map((item, index) => ({
    ...item,
    ...link,
    position: index + 1,
    source_id: id.slice(0, -1) + [1, 2, 2, 3, 4, 4, 5][index],
    kind: 'customer_invoice',
    purpose: [3, 4].includes(index) ? 'deposit' : 'revenue',
    tax_category: 'S',
    tax_rate_basis_points: index === 1 ? 700 : 1900,
  })),
  partners: SKR03_EXPORT.partners.map((partner, index) => ({
    ...partner,
    ...link,
    holder_id: id.slice(0, -1) + (index + 1),
  })),
  totals: {
    customer_invoice: { ...SKR03_EXPORT.totals.customer_invoice, documents: 5, open_change_cents: 136262 },
  },
};
