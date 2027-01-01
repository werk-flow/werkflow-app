// WerkFlow KI's tools over the in-memory database, driven through the real
// turn route, harness and replay provider. The page readers run for real; the
// list functions they call answer from the world's tables by organization,
// role and a plain text match, as their SQL does (supabase/tests/
// operational_list_pages.sql and global_search_matches.sql prove the SQL).
import { z } from '@/lib/zod';
import { CALLER_ID, ORGANIZATION_A, ORGANIZATION_B, tableRows } from './action-boundary-world';
import { installApprovalFunctions } from './ai-approval-world';
import { offerAnswer, seedOfferTables } from './ai-offer-world';
import { type AiTurnWorld, installAiTurnWorld, postTurn, readTurn, resetAiTables } from './ai-turn-world';

type Row = Record<string, unknown>;

export const COWORKER_ID = '31000000-0000-4000-8000-000000000001';
export const IDS = {
  client: '34000000-0000-4000-8000-000000000001',
  foreignClient: '34000000-0000-4000-8000-000000000002',
  assignedJob: '35000000-0000-4000-8000-000000000001',
  coworkerJob: '35000000-0000-4000-8000-000000000002',
  foreignJob: '35000000-0000-4000-8000-000000000003',
  item: '36000000-0000-4000-8000-000000000001',
  foreignItem: '36000000-0000-4000-8000-000000000002',
  supplier: '37000000-0000-4000-8000-000000000001',
  site: '34100000-0000-4000-8000-000000000001',
  contact: '34200000-0000-4000-8000-000000000001',
  workLead: '35200000-0000-4000-8000-000000000001',
  order: '38000000-0000-4000-8000-000000000001',
  foreignOrder: '38000000-0000-4000-8000-000000000002',
  fittingLine: '38100000-0000-4000-8000-000000000001',
  pipeLine: '38100000-0000-4000-8000-000000000002',
  location: '38200000-0000-4000-8000-000000000001',
} as const;
/** What only the office's job page shows: `auftrag_lesen` must leave both out. */
export const OFFICE_ONLY = {
  billingRecipient: 'Hausverwaltung Lindenhof GmbH',
  workLead: IDS.workLead,
} as const;
/** A sale price only the item row holds: it must never reach the model (B19). */
export const SALE_PRICE_CENTS = 4711;
/**
 * What the assigned job's order costs: the office's priced order read
 * (`get_work_orders`) holds it, and a scope answer carries it in a key and a
 * text the field projection drops. `auftrag_lesen` must return none of it.
 */
export const ORDER_PRICE = {
  cents: 98_765,
  text: 'Festpreis 987,65 €',
  scopeLine: 'Gas-Brennwerttherme montieren',
};
const createdAt = '2026-11-02T08:00:00.000Z';

/** Each organization's one customer. */
const CUSTOMER_NAMES: Record<string, string> = {
  [ORGANIZATION_A]: 'Müller Haustechnik',
  [ORGANIZATION_B]: 'Müller Bau',
};

const client = (id: string, organizationId: string): Row => ({
  id,
  organization_id: organizationId,
  name: CUSTOMER_NAMES[organizationId],
  client_type: 'gewerblich',
  customer_number: 'K-1001',
  email: null,
  phone: '0711 12345',
  address: 'Lindenstraße 1, 70173 Stuttgart',
  notes: null,
  created_at: createdAt,
  updated_at: createdAt,
});

const job = (id: string, organizationId: string, clientId: string, title: string): Row => ({
  id,
  organization_id: organizationId,
  project_id: null,
  client_id: clientId,
  client: { id: clientId, organization_id: organizationId, name: CUSTOMER_NAMES[organizationId] },
  site_id: null,
  contact_id: null,
  job_number: `A-${id.slice(-1)}`,
  source_number: null,
  title,
  description: null,
  status: 'nicht_bearbeitet',
  execution_state: null,
  execution_version: 0,
  priority: 'mittel',
  planned_date: null,
  planned_time: null,
  estimated_duration_minutes: null,
  planned_working_minutes: null,
  actual_completion_date: null,
  location: null,
  created_by: CALLER_ID,
  created_at: createdAt,
  updated_at: createdAt,
});

/** The assigned job as its page reads it: site, contact, a visit, billing parties and a work lead. */
const assignedJob = (title: string): Row => ({
  ...job(IDS.assignedJob, ORGANIZATION_A, IDS.client, title),
  site_id: IDS.site,
  contact_id: IDS.contact,
  description: 'Jährliche Wartung der Gastherme',
  planned_date: '2026-11-03',
  work_billing_parties: [
    {
      version: 1,
      source: 'objekt',
      client_id: IDS.client,
      recipient_client_id: IDS.client,
      recipient_name: OFFICE_ONLY.billingRecipient,
      recipient_address: 'Hofweg 1, 10117 Berlin',
      created_at: createdAt,
      auftraggeber: { name: 'Müller Haustechnik' },
    },
  ],
  // The job's order, embedded in the job read: the job page then reads its scope.
  job_orders: [{ id: '35500000-0000-4000-8000-000000000001' }],
  work_leads: [
    {
      id: IDS.workLead,
      employee_record_id: '35300000-0000-4000-8000-000000000001',
      started_at: createdAt,
      started_by: COWORKER_ID,
      ended_at: null,
      ended_by: null,
    },
  ],
});

const assignment = (index: number, organizationId: string, jobId: string, userId: string): Row => ({
  id: `35100000-0000-4000-8000-00000000000${index}`,
  organization_id: organizationId,
  job_id: jobId,
  user_id: userId,
  assigned_by: COWORKER_ID,
  assigned_at: createdAt,
});

const item = (id: string, organizationId: string, name: string): Row => ({
  id,
  organization_id: organizationId,
  item_type: 'material',
  name,
  description: null,
  category_id: null,
  unit: 'm',
  internal_sku: 'CU-15',
  manufacturer: 'Viega',
  supplier_id: null,
  supplier_article_number: null,
  purchase_price_cents: SALE_PRICE_CENTS - 1000,
  sale_price_cents: SALE_PRICE_CENTS,
  currency_code: 'EUR',
  tax_rate_basis_points: 1900,
  is_billable: true,
  global_minimum_stock: 0,
  global_target_stock: null,
  track_quantity: true,
  track_individual_assets: false,
  notes: null,
  is_active: true,
  created_at: createdAt,
  updated_at: createdAt,
});

/** The rows the job page reads beside the job: the team's names, the site and the contact. */
/** An open order from the wholesaler, as the order page reads it, with its embeds. */
const order = (id: string, organizationId: string, number: string): Row => ({
  id,
  organization_id: organizationId,
  state: 'bestellt',
  supplier_order_number: number,
  kommission: null,
  created_at: createdAt,
  created_by: CALLER_ID,
  cancelled_at: null,
  cancelled_by: null,
  supplier: { name: 'GC Großhandel' },
  job: null,
  project: null,
  location: { id: IDS.location, name: 'Hauptlager' },
});

/** An order line: `GC-22090` fittings by the piece, `GC-15015` pipe ordered in Stangen of 5 m. */
const orderLine = (id: string, organizationId: string, orderId: string, fitting: boolean): Row => ({
  id,
  organization_id: organizationId,
  order_id: orderId,
  position: fitting ? 1 : 2,
  supplier_article_number: fitting ? 'GC-22090' : 'GC-15015',
  short_text: fitting ? 'Pressfitting Bogen 90° 22 mm' : 'Kupferrohr 15 x 1 mm',
  item_id: IDS.item,
  quantity: fitting ? 20 : 4,
  unit: fitting ? 'piece' : 'rod',
  unit_text: fitting ? 'Stück' : 'Stange',
  quantity_in_base_unit: 20,
  base_unit: fitting ? 'piece' : 'meter',
  received_quantity_in_base_unit: 0,
  price_cents: null,
  price_quantity: 1,
});

/** One open order of the caller's organization and one of another, both carrying the same articles. */
const orderTables = (): Record<string, Row[]> => ({
  inventory_purchase_orders: [
    order(IDS.order, ORGANIZATION_A, 'B-4711'),
    order(IDS.foreignOrder, ORGANIZATION_B, 'B-9999'),
  ],
  inventory_purchase_order_lines: [
    orderLine(IDS.fittingLine, ORGANIZATION_A, IDS.order, true),
    orderLine(IDS.pipeLine, ORGANIZATION_A, IDS.order, false),
    orderLine('38100000-0000-4000-8000-000000000009', ORGANIZATION_B, IDS.foreignOrder, true),
  ],
  inventory_goods_receipts: [],
  inventory_goods_receipt_lines: [],
  job_material_lines: [],
});

const jobDetailTables = (): Record<string, Row[]> => ({
  profiles: [
    {
      id: CALLER_ID,
      first_name: 'Erika',
      last_name: 'Muster',
      email: 'erika@example.test',
      avatar_path: null,
    },
    {
      id: COWORKER_ID,
      first_name: 'Max',
      last_name: 'Kollege',
      email: 'max@example.test',
      avatar_path: null,
    },
  ],
  client_sites: [
    {
      id: IDS.site,
      organization_id: ORGANIZATION_A,
      client_id: IDS.client,
      name: 'Wohnhaus Lindenstraße',
      street: 'Gartenweg 2',
      postal_code: '70173',
      city: 'Stuttgart',
      access_notes: 'Schlüssel beim Hausmeister',
      notes: 'Interne Standortnotiz',
      primary_contact_id: IDS.contact,
      is_primary: true,
      is_active: true,
      created_by: CALLER_ID,
      created_at: createdAt,
      updated_at: createdAt,
    },
  ],
  client_contacts: [
    {
      id: IDS.contact,
      organization_id: ORGANIZATION_A,
      client_id: IDS.client,
      name: 'Anna Müller',
      role: 'Eigentümerin',
      email: 'anna@example.test',
      phone: '0170 5678',
      notes: 'Interne Kontaktnotiz',
      is_primary: true,
      is_active: true,
      created_by: CALLER_ID,
      created_at: createdAt,
      updated_at: createdAt,
    },
  ],
});

/** Seeds both organizations: a job title of A carries `jobTitle`, so an injection case can poison it. */
export function seedToolTables(world: AiTurnWorld, jobTitle = 'Heizung Müller warten'): void {
  Object.assign(world.tables, {
    clients: [client(IDS.client, ORGANIZATION_A), client(IDS.foreignClient, ORGANIZATION_B)],
    jobs: [
      assignedJob(jobTitle),
      job(IDS.coworkerJob, ORGANIZATION_A, IDS.client, 'Heizung Keller tauschen'),
      job(IDS.foreignJob, ORGANIZATION_B, IDS.foreignClient, 'Heizung Fremdfirma'),
    ],
    job_assignments: [
      assignment(1, ORGANIZATION_A, IDS.assignedJob, CALLER_ID),
      assignment(2, ORGANIZATION_A, IDS.coworkerJob, COWORKER_ID),
      assignment(3, ORGANIZATION_B, IDS.foreignJob, CALLER_ID),
      assignment(4, ORGANIZATION_A, IDS.assignedJob, COWORKER_ID),
    ],
    ...jobDetailTables(),
    ...orderTables(),
    planning_occurrences: [
      {
        id: '35400000-0000-4000-8000-000000000001',
        organization_id: ORGANIZATION_A,
        job_id: IDS.assignedJob,
        status: 'scheduled',
      },
    ],
    projects: [],
    inventory_items: [
      item(IDS.item, ORGANIZATION_A, 'Kupferrohr 15 mm'),
      item(IDS.foreignItem, ORGANIZATION_B, 'Kupferrohr 18 mm'),
    ],
    inventory_suppliers: [
      { id: IDS.supplier, organization_id: ORGANIZATION_A, name: 'GC Großhandel', is_active: true },
    ],
    inventory_item_suppliers: [
      {
        id: '37100000-0000-4000-8000-000000000001',
        organization_id: ORGANIZATION_A,
        item_id: IDS.item,
        supplier_id: IDS.supplier,
        supplier_article_number: 'GC-15015',
        purchase_unit: 'Stange',
        pack_quantity: 1,
        base_quantity: 5,
        is_preferred: true,
      },
    ],
    inventory_item_prices: [],
    inventory_item_barcodes: [],
    order_scope_lines: [
      {
        number: '1.1',
        kind: 'free',
        name: ORDER_PRICE.scopeLine,
        description: 'Inklusive Abgasleitung',
        quantity: '1.000',
        unitLabel: 'Stk',
        netCents: ORDER_PRICE.cents,
      },
      {
        number: null,
        kind: 'text',
        name: ORDER_PRICE.text,
        description: '',
        quantity: null,
        unitLabel: null,
      },
    ],
  });
}

const matches = (value: unknown, search: string): boolean =>
  !search || (typeof value === 'string' && value.toLowerCase().includes(search.toLowerCase()));

const sectionQuerySchema = z.object({
  enabled: z.boolean(),
  search: z.string(),
  clientIds: z.array(z.string()),
  pageSize: z.number(),
  undated: z.boolean().optional(),
  withClient: z.boolean().optional(),
});
const jobQueriesSchema = z.object({
  active: sectionQuerySchema.optional(),
  parked: sectionQuerySchema.optional(),
});

/**
 * `list_job_entries_page`: the open jobs of the organization the call names,
 * an employee's only when assigned, only those without a date when the query
 * asks for none (`undated`), and only those with a customer when it asks for
 * one (`withClient`). Every seeded job is open, so the parked
 * and finished sections hold none. Like the database, it counts a section a
 * query names even when its page is off, and lists it only when on.
 */
function jobEntriesPage(world: AiTurnWorld, args: Row) {
  const queries = jobQueriesSchema.parse(args.p_queries);
  const visible = tableRows(world, 'jobs').filter(
    (row) =>
      row.organization_id === args.p_organization_id &&
      (args.p_is_manager === true ||
        tableRows(world, 'job_assignments').some(
          (link) => link.job_id === row.id && link.user_id === args.p_user_id,
        )),
  );
  const section = (query: z.infer<typeof sectionQuerySchema> | undefined, rows: Row[]) => {
    const found = rows.filter(
      (row) =>
        query !== undefined &&
        (matches(row.title, query.search) || matches(row.job_number, query.search)) &&
        (query.clientIds.length === 0 || query.clientIds.includes(String(row.client_id))) &&
        (!query.undated || row.planned_date === null) &&
        (!query.withClient || row.client_id !== null),
    );
    const entries = (query?.enabled ? found.slice(0, query.pageSize) : []).map((row) => ({
      id: row.id,
      type: 'standalone-job',
      jobCount: 0,
      completedJobCount: 0,
      inProgressJobCount: 0,
      parkedJobCount: 0,
      cancelledJobCount: 0,
      interruptedByJobs: false,
      assignedUserIds: [],
    }));
    const total = found.length;
    return {
      entries,
      total,
      statusCounts: { alle: total, not_started: total, in_progress: 0, interrupted: 0 },
    };
  };
  const empty = section(queries.parked, []);
  return { active: section(queries.active, visible), parked: empty, archived: empty };
}

function customerPage(world: AiTurnWorld, args: Row) {
  const search = String(args.p_search);
  const found = tableRows(world, 'clients').filter(
    (row) => row.organization_id === args.p_organization_id && matches(row.name, search),
  );
  const clients = found.slice(0, Number(args.p_page_size)).map((row) => ({
    id: row.id,
    organizationId: row.organization_id,
    name: row.name,
    clientType: row.client_type,
    customerNumber: row.customer_number,
    email: row.email,
    phone: row.phone,
    address: row.address,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    matchedSites: [],
    matchedSiteTotal: 0,
  }));
  return { total: found.length, clients };
}

function inventoryPage(world: AiTurnWorld, args: Row) {
  const { search } = z.object({ search: z.string() }).parse(args.p_query);
  const ids = tableRows(world, 'inventory_items')
    .filter((row) => row.organization_id === args.p_organization_id && matches(row.name, search))
    .map((row) => row.id);
  const summaryKeys = ['totalItems', 'shortfallItems', 'lowStockItems', 'outOfStockItems', 'plannedQuantity'];
  const restKeys = ['totalOnHand', 'stockedItems', 'plannedItems'];
  return {
    ids,
    supportIds: ids,
    total: ids.length,
    locationIds: [],
    locationCounts: {},
    summary: Object.fromEntries([...summaryKeys, ...restKeys].map((key) => [key, 0])),
  };
}

/**
 * The answers of the order reads for the assigned job's order, whose lines are
 * the world's `order_scope_lines`. Only the priced read holds the price; the
 * scope answer carries it anyway, in a key and a text line about the price,
 * so a tool that passed the answer on without the field projection shows them.
 */
function orderAnswer(world: AiTurnWorld, name: string, args: Row): unknown {
  if (args.p_organization_id !== ORGANIZATION_A || args.p_work_id !== IDS.assignedJob) return [];
  const sections = [{ number: '1', title: 'Heizung', lines: tableRows(world, 'order_scope_lines') }];
  const order = { offerNumber: 'AN-2026-0007', workKind: 'job', sections };
  if (name === 'get_work_scope') return [order];
  return [{ ...order, netCents: ORDER_PRICE.cents, taxCents: 0, grossCents: ORDER_PRICE.cents }];
}

/** The page readers' list functions; null for a function the AI fixture world answers. */
function readerAnswer(world: AiTurnWorld, name: string, args: Row): { data: unknown; error: null } | null {
  if (name === 'get_work_scope' || name === 'get_work_orders')
    return { data: orderAnswer(world, name, args), error: null };
  if (name === 'list_job_entries_page') return { data: jobEntriesPage(world, args), error: null };
  if (name === 'list_customer_page') return { data: customerPage(world, args), error: null };
  if (name === 'list_inventory_page') return { data: inventoryPage(world, args), error: null };
  if (name === 'read_inventory_open_material_demand') return { data: [], error: null };
  if (name === 'read_inventory_item_prices_on_day') return { data: [], error: null };
  // The wholesaler catalog holds nothing unless a case answers the search itself.
  if (name === 'search_supplier_catalog_articles') return { data: [], error: null };
  return null;
}

/**
 * propose_organization_memory as the database answers it (werk-flow/werkflow-planning#539): a
 * proposal of an Admin or Büro member of the organization waits in its queue; anyone else is refused.
 */
function proposeAnswer(world: AiTurnWorld, args: Row): { data: unknown; error: { message: string } | null } {
  const member = world.memberships.find((membership) => membership.orgId === args.p_organization_id);
  if (member?.role !== 'admin' && member?.role !== 'buero')
    return { data: null, error: { message: 'not_authorized' } };
  const id = `proposal-${tableRows(world, 'ai_memory_proposals').length + 1}`;
  world.tables.ai_memory_proposals = [
    ...tableRows(world, 'ai_memory_proposals'),
    {
      id,
      organization_id: args.p_organization_id,
      document: args.p_document,
      change: args.p_change,
      proposed_by: args.p_user_id,
      thread_id: args.p_thread_id,
      call_key: args.p_call_key,
    },
  ];
  return { data: id, error: null };
}

export async function installAiToolWorld(): Promise<AiTurnWorld> {
  const world = await installAiTurnWorld();
  const answerAi = world.rpc;
  world.rpc = (call) =>
    (call.name === 'propose_organization_memory' ? proposeAnswer(world, call.args) : null) ??
    readerAnswer(world, call.name, call.args) ??
    offerAnswer(world, call.name, call.args) ??
    answerAi(call);
  installApprovalFunctions(world);
  seedToolTables(world);
  seedOfferTables(world);
  return world;
}

type Request = AiTurnWorld['streamRequests'][number];

/** The names of the tools a model request offered. */
export const offeredTools = (request: Request | undefined): string[] =>
  (request?.tools ?? []).map((tool) => tool.name).toSorted();

/** Each tool result a model request carried, as the model reads it. */
export function toolResults(request: Request | undefined): Array<{ tool: string; output: unknown }> {
  return (request?.prompt ?? []).flatMap((message) =>
    message.role === 'tool'
      ? message.content.flatMap((part) =>
          part.type === 'tool-result' ? [{ tool: part.toolName, output: part.output }] : [],
        )
      : [],
  );
}

/**
 * Posts one turn in which the model calls `name` with `input`, as the signed-in
 * caller, from the panel of `subject` when given. Returns the route's status and the one tool result the model read.
 */
export async function callTool(
  world: AiTurnWorld,
  name: string,
  input: Row,
  subject?: Row,
): Promise<{ status: number; output: unknown }> {
  // A fresh turn ledger and thread for the caller the case signed in.
  const { callerId, memberships, activeOrganizationCookie } = world;
  resetAiTables(world);
  Object.assign(world, { callerId, memberships, activeOrganizationCookie });
  const response = await postTurn(
    `[replay:werkzeug] ${JSON.stringify({ name, input })}`,
    subject ? { subject } : {},
  );
  if (response.status !== 200) return { status: response.status, output: null };
  await readTurn(world, response);
  const [result, ...rest] = toolResults(world.streamRequests[1]);
  if (!result || rest.length > 0) throw new Error(`${name}: the model must read exactly one tool result`);
  return { status: response.status, output: result.output };
}
