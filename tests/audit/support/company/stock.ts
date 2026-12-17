import { createHash, randomUUID } from 'node:crypto';
import { getInventoryUnitLabel } from '../../../../lib/inventory/types';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import type { CompanySeed } from './records';

const LOCATIONS = [
  { key: 'lager', name: 'Lager Werkstraße', type: 'storage' },
  { key: 'bus1', name: 'Bus 1 (Kim und Mehmet)', type: 'vehicle' },
  { key: 'bus2', name: 'Bus 2 (Kundendienst und Notdienst)', type: 'vehicle' },
] as const;

type Article = {
  key: string;
  sku: string;
  name: string;
  maker: string;
  supplier: 'Großhandel Musterstadt' | 'Rohrhandel Beispiel';
  unit: string;
  /** Pieces on the shelf, and the stock below which the list warns. */
  stock: number;
  minimum: number;
  /** Cents. */
  buy: number;
  sell: number;
  at?: (typeof LOCATIONS)[number]['key'];
};

const ARTICLES: readonly Article[] = [
  {
    key: 'rohr28',
    sku: 'ES-28',
    name: 'Edelstahlrohr 28 mm, Stange 6 m',
    maker: 'Rohrwerk Muster',
    supplier: 'Rohrhandel Beispiel',
    unit: 'meter',
    stock: 84,
    minimum: 36,
    buy: 1460,
    sell: 2190,
  },
  {
    key: 'rohr15',
    sku: 'KU-15',
    name: 'Kupferrohr 15 mm, Ring 25 m',
    maker: 'Rohrwerk Muster',
    supplier: 'Rohrhandel Beispiel',
    unit: 'meter',
    stock: 18,
    minimum: 50,
    buy: 610,
    sell: 985,
  },
  {
    key: 'fitting',
    sku: 'PF-28-90',
    name: 'Pressbogen 28 mm, 90 Grad',
    maker: 'Fittingbau Beispiel',
    supplier: 'Rohrhandel Beispiel',
    unit: 'piece',
    stock: 46,
    minimum: 20,
    buy: 980,
    sell: 1520,
  },
  {
    key: 'kugelhahn',
    sku: 'KH-28',
    name: 'Kugelhahn 28 mm mit Entleerung',
    maker: 'Fittingbau Beispiel',
    supplier: 'Großhandel Musterstadt',
    unit: 'piece',
    stock: 9,
    minimum: 10,
    buy: 2240,
    sell: 3590,
  },
  {
    key: 'daemmung',
    sku: 'DS-28-30',
    name: 'Dämmschale 28 mm, 30 mm stark, alukaschiert',
    maker: 'Dämmtechnik Muster',
    supplier: 'Großhandel Musterstadt',
    unit: 'meter',
    stock: 62,
    minimum: 40,
    buy: 540,
    sell: 890,
  },
  {
    key: 'siphon',
    sku: 'SI-RO',
    name: 'Röhrengeruchsverschluss DN 32, verchromt',
    maker: 'Sanitärbau Beispiel',
    supplier: 'Großhandel Musterstadt',
    unit: 'piece',
    stock: 14,
    minimum: 6,
    buy: 1380,
    sell: 2490,
    at: 'bus1',
  },
  {
    key: 'dichtung',
    sku: 'DI-SET',
    name: 'Dichtungssortiment für Armaturen',
    maker: 'Sanitärbau Beispiel',
    supplier: 'Großhandel Musterstadt',
    unit: 'set',
    stock: 5,
    minimum: 2,
    buy: 1690,
    sell: 2950,
    at: 'bus2',
  },
  {
    key: 'pumpe',
    sku: 'HP-25-60',
    name: 'Hocheffizienzpumpe 25/6, Baulänge 180 mm',
    maker: 'Pumpenbau Beispiel',
    supplier: 'Großhandel Musterstadt',
    unit: 'piece',
    stock: 2,
    minimum: 2,
    buy: 18_900,
    sell: 27_900,
  },
  {
    key: 'thermostat',
    sku: 'TV-15',
    name: 'Thermostatventil 15 mm, voreinstellbar',
    maker: 'Ventilbau Muster',
    supplier: 'Großhandel Musterstadt',
    unit: 'piece',
    stock: 0,
    minimum: 12,
    buy: 1580,
    sell: 2490,
  },
  {
    key: 'glykol',
    sku: 'FS-20',
    name: 'Frostschutz für Heizkreise, Kanister 20 l',
    maker: 'Chemie Muster',
    supplier: 'Großhandel Musterstadt',
    unit: 'liter',
    stock: 60,
    minimum: 20,
    buy: 420,
    sell: 760,
  },
];

/** Planned material by work: the article and how much of it. */
const PLANNED: readonly (readonly [
  target: 'job' | 'project',
  key: string,
  article: string,
  quantity: number,
])[] = [
  ['job', 'strang3', 'rohr28', 18],
  ['job', 'strang3', 'fitting', 12],
  ['job', 'strang3', 'daemmung', 18],
  ['job', 'waermepumpe', 'glykol', 40],
  ['job', 'waermepumpe', 'kugelhahn', 6],
  ['job', 'backstube', 'siphon', 1],
  ['job', 'pumpe', 'pumpe', 3],
  ['project', 'heizzentrale', 'thermostat', 61],
];

/** The store and the vans, what is in them, what the work needs and used, and what is on its way. */
export async function seedStock(seed: CompanySeed): Promise<void> {
  const { admin, organizationId, officeId, records } = seed;
  const office = { p_organization_id: organizationId, p_actor_id: officeId };
  for (const { key, name, type } of LOCATIONS) {
    const { data } = await admin
      .from('inventory_locations')
      .insert({ organization_id: organizationId, name, location_type: type, created_by: officeId })
      .select('id')
      .single()
      .throwOnError();
    records.add('location', key, data.id);
  }
  for (const article of ARTICLES) {
    const { data } = await admin
      .rpc(
        'save_inventory_item',
        rpcArgs('save_inventory_item', {
          ...office,
          p_item_id: null,
          p_item: {
            item_type: 'material',
            name: article.name,
            unit: article.unit,
            internal_sku: article.sku,
            manufacturer: article.maker,
            purchase_price_cents: article.buy,
            sale_price_cents: article.sell,
            is_billable: true,
            global_minimum_stock: article.minimum,
            track_quantity: true,
            track_individual_assets: false,
          },
          p_supplier_name: article.supplier,
          p_barcode: null,
          p_initial_location_id: article.stock ? records.id('location', article.at ?? 'lager') : null,
          p_initial_quantity: article.stock,
        }),
      )
      .throwOnError();
    records.add('article', article.key, data.id);
  }
  for (const [target, key, article, quantity] of PLANNED) {
    await admin
      .rpc(
        'plan_job_material',
        rpcArgs('plan_job_material', {
          ...office,
          p_job_id: target === 'job' ? records.id('job', key) : null,
          p_project_id: target === 'project' ? records.id('project', key) : null,
          p_item_id: records.id('article', article),
          p_planned_quantity: quantity,
          p_preferred_location_id: records.id('location', article === 'siphon' ? 'bus1' : 'lager'),
          p_notes: null,
          p_source_kind: null,
          p_source_id: null,
        }),
      )
      .throwOnError();
  }
  for (const [article, quantity] of [
    ['rohr28', 1.5],
    ['fitting', 4],
    ['kugelhahn', 1],
  ] as const) {
    const lineId = randomUUID();
    await admin
      .rpc(
        'take_unplanned_inventory_material',
        rpcArgs('take_unplanned_inventory_material', {
          ...office,
          p_job_id: records.id('job', 'rohrbruch'),
          p_project_id: null,
          p_item_id: records.id('article', article),
          p_location_id: records.id('location', 'lager'),
          p_quantity: quantity,
          p_reason: 'Für Auftrag entnommen',
          p_notes: null,
          p_operation_id: randomUUID(),
          p_line_id: lineId,
        }),
      )
      .throwOnError();
    await admin
      .rpc(
        'record_job_material_use',
        rpcArgs('record_job_material_use', {
          ...office,
          p_job_material_line_id: lineId,
          p_quantity: quantity,
          p_note: null,
          p_operation_id: randomUUID(),
        }),
      )
      .throwOnError();
  }
  await seedOrders(seed);
  await seedCount(seed);
}

/** Two orders that are on their way and a shopping basket that waits for the office. */
async function seedOrders(seed: CompanySeed): Promise<void> {
  const { admin, organizationId, officeId, records } = seed;
  const office = { p_organization_id: organizationId, p_actor_id: officeId };
  const { data: suppliers } = await admin
    .from('inventory_suppliers')
    .select('id, name')
    .eq('organization_id', organizationId)
    .throwOnError();
  const supplier = (name: Article['supplier']): string => {
    const found = suppliers.find((row) => row.name === name);
    if (!found) throw new Error(`The company has no supplier „${name}“.`);
    return found.id;
  };
  for (const { key, from, number, note, job, articles } of [
    {
      key: 'ventile',
      from: 'Großhandel Musterstadt',
      number: 'GM-20418',
      note: 'Wohnanlage Sonnenhang, Haus 3 bis 7',
      job: null,
      articles: [
        ['thermostat', 72],
        ['kugelhahn', 10],
      ],
    },
    {
      key: 'kupfer',
      from: 'Rohrhandel Beispiel',
      number: 'RB-7731',
      note: 'Strang 3',
      job: 'strang3',
      articles: [['rohr15', 50]],
    },
  ] as const) {
    const { data } = await admin
      .rpc(
        'create_purchase_order',
        rpcArgs('create_purchase_order', {
          ...office,
          p_operation_id: randomUUID(),
          p_supplier_id: supplier(from),
          p_job_id: job && records.id('job', job),
          p_project_id: null,
          p_location_id: job ? null : records.id('location', 'lager'),
          p_state: 'bestellt',
          p_supplier_order_number: number,
          p_kommission: note,
          p_lines: articles.map(([article, quantity]) => {
            const row = ARTICLES.find((candidate) => candidate.key === article);
            if (!row) throw new Error(`The company has no article „${article}“.`);
            return {
              itemId: records.id('article', article),
              supplierArticleNumber: row.sku,
              quantity,
              unit: row.unit,
              unitText: getInventoryUnitLabel(row.unit),
              priceCents: row.buy,
              priceQuantity: 1,
            };
          }),
        }),
      )
      .throwOnError();
    records.add('order', key, data);
  }
  await seedBasket(seed, supplier('Großhandel Musterstadt'));
}

// No deployment offers a wholesaler of this key, so no screen can open its shop.
const SHOP = 'audit-ids-shop';

/** A basket the wholesaler's shop sent back, which the office has still to take over. */
async function seedBasket(seed: CompanySeed, supplierId: string): Promise<void> {
  const { admin, organizationId, ownerId, records } = seed;
  const owner = { p_organization_id: organizationId, p_actor_id: ownerId };
  await admin
    .rpc(
      'save_inventory_supplier_connection',
      rpcArgs('save_inventory_supplier_connection', {
        ...owner,
        p_wholesaler_key: SHOP,
        p_supplier_id: supplierId,
        p_supplier_name: null,
        p_user_name: 'beispiel',
        p_customer_number: null,
        // A placeholder: nothing opens this login.
        p_password_ciphertext: 'cGxhY2Vob2xkZXI=',
        p_password_key_version: 1,
        p_client_secret: 'keep',
        p_client_secret_ciphertext: null,
        p_client_secret_key_version: null,
        p_expected_connection_id: null,
        p_expected_revision: null,
      }),
    )
    .throwOnError();
  const tokenHash = createHash('sha256').update(randomUUID()).digest('hex');
  const { data: basketId } = await admin
    .rpc(
      'open_ids_basket',
      rpcArgs('open_ids_basket', {
        ...owner,
        p_wholesaler_key: SHOP,
        p_supplier_id: supplierId,
        p_job_id: null,
        p_project_id: null,
        p_location_id: records.id('location', 'lager'),
        p_token_hash: tokenHash,
      }),
    )
    .throwOnError();
  records.add('basket', 'lager', basketId);
  await admin
    .rpc(
      'receive_ids_basket',
      rpcArgs('receive_ids_basket', {
        p_token_hash: tokenHash,
        p_return_kind: 'bestellt',
        p_return_flag_missing: false,
        p_header: {
          supplierOrderNumber: 'GM-20455',
          kommission: 'Lager auffüllen',
          deliveryDate: null,
          deliveryWeek: null,
          deliveryYear: null,
          modeOfShipment: null,
          driverNote: null,
        },
        p_lines: (
          [
            ['KH-28', '10', 'PCE', 'Kugelhahn 28 mm mit Entleerung', '224.00'],
            ['DS-28-30', '40', 'MTR', 'Dämmschale 28 mm, 30 mm stark, alukaschiert', '216.00'],
            ['WM-90', '2', 'PCE', 'Wandmontageplatte für Vorwandelement, verzinkt', '58.40'],
          ] as const
        ).map(([articleNumber, quantity, unitCode, shortText, netPrice]) => ({
          kind: null,
          articleNumber,
          gtin: null,
          quantity,
          unitCode,
          shortText,
          netPrice,
          priceBasis: '1',
          notice: null,
          errorCode: null,
          errorText: null,
          technicalClarification: false,
          hasRawMaterialSurcharge: false,
        })),
        p_failure: null,
      }),
    )
    .throwOnError();
}

/** The count of the store that the office started and has half done. */
async function seedCount(seed: CompanySeed): Promise<void> {
  const { admin, organizationId, officeId, records } = seed;
  const office = { p_organization_id: organizationId, p_actor_id: officeId };
  const { data: countId } = await admin
    .rpc('start_inventory_stock_count', { ...office, p_location_id: records.id('location', 'lager') })
    .throwOnError();
  records.add('count', 'lager', countId);
  for (const [article, quantity] of [
    ['rohr28', 78],
    ['fitting', 46],
    ['kugelhahn', 11],
  ] as const)
    await admin
      .rpc('save_inventory_stock_count_line', {
        ...office,
        p_stock_count_id: countId,
        p_item_id: records.id('article', article),
        p_counted_quantity: quantity,
      })
      .throwOnError();
}
