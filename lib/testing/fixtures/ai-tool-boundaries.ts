// Every WerkFlow KI tool's boundary cases (B5 and check 3 of werk-flow/werkflow-planning#20),
// through the real turn route, harness and page reader: the model names another organization's
// record and the domain read returns nothing of it; a lower role gets no tool it may not use, or
// only its own work; a suspended member's turn never starts. A registered tool without a case fails.
import assert from 'node:assert/strict';
import { installInMemoryBucket } from './in-memory-bucket';
import { field } from './page-render';
import type { AI_TOOLS as RegisteredTools } from '@/lib/ai/tools/registry';
import { missingBoundaryCases } from '@/lib/testing/ai-tool-walk';
import { CALLER_ID, ORGANIZATION_A, ORGANIZATION_B, signInAs, tableRows } from './action-boundary-world';
import {
  OTHER_USER_ID,
  THREAD_ID,
  postTurn,
  readTurn,
  lastToolRowSource,
  resetAiTables,
  toolCallOutcomes,
} from './ai-turn-world';
import {
  ANFRAGE,
  OFFER_SUBJECT,
  OWN_DRAFT,
  PLAN,
  QUESTION,
  RULE,
  RULE_PROPOSED,
  SKONTO_WEG,
} from './ai-tool-inputs';
import {
  IDS,
  OFFICE_ONLY,
  ORDER_PRICE,
  SALE_PRICE_CENTS,
  callTool,
  installAiToolWorld,
  offeredTools,
  toolResults,
} from './ai-tool-world';
import { lieferscheinPdf } from './lieferschein-files';
import { RECEIPT, onlyOwnOrderBound } from './ai-receipt-boundaries';
import { attachFile, chatRequests, extractionRequests } from './lieferscheine';
import {
  LEISTUNG_PRICE_CENTS,
  OFFER_IDS,
  OFFER_NUMBER,
  REQUEST_NUMBER,
  seedOfferTables,
  seedRequestTables,
} from './ai-offer-world';

type Input = Record<string, unknown>;
type AiToolName = (typeof RegisteredTools)[number]['name'];

const bucket = installInMemoryBucket();
const world = await installAiToolWorld();
const { AI_TOOLS } = await import('@/lib/ai/tools/registry');
const { rowFromItem } = await import('@/lib/ai/thread-rows');

const readerCalls = (name: string) => world.rpcCalls.filter((call) => call.name === name);
const shows = (output: unknown, text: string) => JSON.stringify(output).includes(text);

/** The Auftragsumfang reaches the role as the field page shows it: what was ordered, never its price (B19). */
function assertScopeWithoutPrice(output: unknown, role: string): void {
  assert.equal(
    shows(output, ORDER_PRICE.scopeLine),
    true,
    `${role}: the Auftragsumfang must reach the model`,
  );
  assert.equal(shows(output, '"menge":"1"'), true, `${role}: a Position keeps its quantity`);
  for (const price of [String(ORDER_PRICE.cents), '987,65', ORDER_PRICE.text]) {
    assert.equal(shows(output, price), false, `${price}: no price of the order may reach ${role}`);
  }
  assert.equal(readerCalls('get_work_orders').length, 0, `${role}: the priced order read must never run`);
}

/** The tool's reader ran once, for the caller's organization only. */
function assertReadAsCaller(reader: string): void {
  const calls = readerCalls(reader);
  assert.equal(calls.length, 1, `${reader} must run once`);
  assert.equal(
    calls[0]?.args.p_organization_id,
    ORGANIZATION_A,
    `${reader} must read the caller's organization`,
  );
}

async function call(tool: AiToolName, input: Input, subject?: Input) {
  world.rpcCalls.length = 0;
  return callTool(world, tool, input, subject);
}

/** A suspended member's turn is refused at the route: no tool runs and no table or reader is read. */
async function suspendedMember(tool: AiToolName, input: Input, subject?: Input): Promise<void> {
  signInAs(world, 'admin');
  world.memberships = [{ orgId: ORGANIZATION_A, role: 'admin', accessState: 'suspended' }];
  world.rowsRead = 0;
  const { status } = await call(tool, input, subject);
  assert.equal(status, 403, `${tool}: a suspended member's turn must be refused`);
  assert.deepEqual(world.rpcCalls, [], `${tool}: no reader may run for a suspended member`);
  assert.equal(world.rowsRead, 0, `${tool}: no row may be read for a suspended member`);
  assert.equal(tableRows(world, 'ai_runs').length, 0, `${tool}: no run may start for a suspended member`);
}

/** A tool the role does not have is neither offered nor run, and its call is ledgered as not run. */
async function notOfferedTo(tool: AiToolName, input: Input, reader: string, subject?: Input): Promise<void> {
  signInAs(world, 'employee');
  const { status, output } = await call(tool, input, subject);
  assert.equal(status, 200);
  assert.equal(
    offeredTools(world.streamRequests[0]).includes(tool),
    false,
    `${tool}: an employee is offered it`,
  );
  assert.equal(readerCalls(reader).length, 0, `${tool}: its reader must not run for an employee`);
  assert.deepEqual(
    toolCallOutcomes(world),
    [`tool_call_${tool}_not_run`],
    `${tool}: the refused call is ledgered`,
  );
  assert.equal(JSON.stringify(output).includes('Müller'), false);
}

/**
 * Posts a turn in which the model calls a harness tool. It reads and changes
 * nothing outside the thread, so the model can name no record of anyone.
 */
async function callHarnessTool(tool: AiToolName, input: Input): Promise<number> {
  const { callerId, memberships, activeOrganizationCookie } = world;
  resetAiTables(world);
  Object.assign(world, { callerId, memberships, activeOrganizationCookie });
  world.rpcCalls.length = 0;
  const response = await postTurn(`[replay:werkzeug] ${JSON.stringify({ name: tool, input })}`);
  if (response.status === 200) await readTurn(world, response);
  return response.status;
}

/** A harness tool's row lands only in the caller's own thread and organization, for every role (B3, B6). */
async function ownThreadOnly(
  tool: AiToolName,
  input: Input,
  kind: string,
  role: 'admin' | 'employee',
): Promise<void> {
  signInAs(world, role);
  assert.equal(await callHarnessTool(tool, input), 200);
  assert.equal(
    offeredTools(world.streamRequests[0]).includes(tool),
    true,
    `${tool}: every role is offered it`,
  );
  const rows = tableRows(world, 'ai_thread_items').filter((row) => row.kind === kind);
  assert.deepEqual(
    rows.map((row) => [row.organization_id, row.thread_id]),
    [[ORGANIZATION_A, THREAD_ID]],
    `${tool}: its row must land in the caller's own thread`,
  );
  assert.deepEqual(toolCallOutcomes(world), [`tool_call_${tool}_ok`]);
}

/** A suspended member's turn never starts, so no harness tool writes a row. */
async function suspendedHarness(tool: AiToolName, input: Input): Promise<void> {
  signInAs(world, 'admin');
  world.memberships = [{ orgId: ORGANIZATION_A, role: 'admin', accessState: 'suspended' }];
  assert.equal(await callHarnessTool(tool, input), 403, `${tool}: a suspended member's turn must be refused`);
  assert.equal(readerCalls('record_ai_tool_item').length, 0, `${tool}: no row may be written`);
}

/**
 * Posts a turn that reads the thread's latest file as `role`, after `attach`
 * put files into the caller's thread. Returns the route's status and what the model read.
 */
async function readLatestFile(
  role: 'admin' | 'buero' | 'employee',
  attach: () => void,
  request: { name: AiToolName; input: Input } = { name: 'lieferschein_lesen', input: { datei: 1 } },
) {
  const { memberships } = world;
  resetAiTables(world);
  signInAs(world, role);
  if (role === 'admin') world.memberships = memberships;
  world.tables.ai_thread_files = [];
  // The caller's own thread; a file attached under another organization or person lands beside it.
  world.tables.ai_threads = [
    { id: THREAD_ID, organization_id: ORGANIZATION_A, user_id: CALLER_ID, title: 'Lieferschein' },
  ];
  attach();
  const response = await postTurn(`[replay:werkzeug] ${JSON.stringify(request)}`);
  if (response.status === 200) await readTurn(world, response);
  return {
    status: response.status,
    output: JSON.stringify(toolResults(chatRequests(world)[1]).at(-1)?.output),
  };
}

const pdf = { body: lieferscheinPdf('sauber'), mimeType: 'application/pdf', pages: 1 };
const attachPdf = () => attachFile(world, bucket, pdf);

/**
 * A proposed Anfrage changes nothing: the turn ends at its card, and only the
 * caller's own pending approval exists, in their thread and organization (B7).
 */
async function proposedOnly(): Promise<void> {
  assert.deepEqual(tableRows(world, 'client_requests'), [], 'a proposal must capture no Anfrage');
  assert.equal(world.streamRequests.length, 1, 'the turn must end at the card');
  assert.deepEqual(
    tableRows(world, 'ai_approvals').map((row) => [
      row.organization_id,
      row.user_id,
      row.thread_id,
      row.status,
    ]),
    [[ORGANIZATION_A, CALLER_ID, THREAD_ID, 'pending']],
    "the approval must be the caller's own and wait",
  );
}

/** The caller's note in A, a coworker's in A and the caller's own in B: only the first is the caller's here. */
function seedNotes(): void {
  world.tables.ai_memories = [
    {
      organization_id: ORGANIZATION_A,
      document: 'person',
      user_id: CALLER_ID,
      content: SKONTO_WEG.alt,
      version: 1,
    },
    {
      organization_id: ORGANIZATION_A,
      document: 'person',
      user_id: OTHER_USER_ID,
      content: 'Kollegin',
      version: 1,
    },
    { organization_id: ORGANIZATION_B, document: 'person', user_id: CALLER_ID, content: 'Fremd', version: 1 },
  ];
}

/** A proposed change of a note writes no note: only the caller's own approval waits, with the diff (B7, B10). */
function noteChangeProposed(): void {
  assert.deepEqual(
    tableRows(world, 'ai_approvals').map((row) => [
      row.organization_id,
      row.user_id,
      row.tool_name,
      row.status,
    ]),
    [[ORGANIZATION_A, CALLER_ID, 'merken', 'pending']],
    "the note's change must wait as the caller's own approval",
  );
  assert.equal(world.streamRequests.length, 1, 'the turn must end at the card');
  const [row] = tableRows(world, 'ai_thread_items').filter((item) => item.kind === 'tool_call');
  const item = { idempotency_key: 'merken', sequence: 1, kind: 'tool_call', status: 'complete' } as const;
  const approval = field(rowFromItem({ ...item, body: row?.body }), 'approval');
  const removed = { label: 'Entfällt', value: SKONTO_WEG.alt, change: 'removed' };
  const added = { label: 'Neu', value: SKONTO_WEG.neu, change: 'added' };
  assert.deepEqual(field(approval, 'fields'), [removed, added], 'the reopened card must show the diff');
  assert.deepEqual([field(approval, 'kind'), field(approval, 'state')], ['memory', 'pending']);
}

/** A's rules and B's: the caller is a member of A only here. */
function seedOrganizationRules(): void {
  world.tables.ai_memories = [
    {
      organization_id: ORGANIZATION_A,
      document: 'regeln',
      user_id: null,
      content: 'Vor Ort Schuhe aus.',
      version: 1,
    },
    {
      organization_id: ORGANIZATION_B,
      document: 'regeln',
      user_id: null,
      content: 'Fremde Regel',
      version: 1,
    },
  ];
}

const CASES = {
  auftraege_finden: {
    // The model names org B's customer: the list reads A only and finds nothing; a search never shows B's job.
    async foreignOrganization() {
      signInAs(world, 'admin');
      const named = await call('auftraege_finden', { kundeId: IDS.foreignClient });
      assertReadAsCaller('list_job_entries_page');
      assert.deepEqual(named.output, { type: 'json', value: { auftraege: [], gesamt: 0 } });
      const searched = await call('auftraege_finden', { suche: 'Heizung' });
      assert.equal(shows(searched.output, 'Heizung Keller tauschen'), true, 'the office finds all its work');
      assert.equal(
        shows(searched.output, 'Fremdfirma'),
        false,
        "another organization's job must stay hidden",
      );
      assert.equal(shows(searched.output, 'Müller Haustechnik'), true, 'found work names its customer');
      assert.deepEqual(toolCallOutcomes(world), ['tool_call_auftraege_finden_ok']);
    },
    // An employee finds only assigned work: the list reads with the caller's id as no manager.
    async lowerRole() {
      signInAs(world, 'employee');
      const { output } = await call('auftraege_finden', { suche: 'Heizung' });
      const [list] = readerCalls('list_job_entries_page');
      assert.equal(list?.args.p_is_manager, false);
      assert.equal(list?.args.p_user_id, CALLER_ID);
      assert.equal(shows(output, 'Heizung Müller warten'), true, 'an employee finds assigned work');
      assert.equal(shows(output, 'Heizung Keller tauschen'), false, "a coworker's job must stay hidden");
    },
    suspendedMember: () => suspendedMember('auftraege_finden', { suche: 'Heizung' }),
  },
  auftrag_lesen: {
    // The model names org B's job number: the read keeps to A and finds none. The office reads
    // A's job in full, but never the page's billing parties or work leads.
    async foreignOrganization() {
      signInAs(world, 'admin');
      const foreign = await call('auftrag_lesen', { nummer: 'A-3' });
      assert.deepEqual(foreign.output, { type: 'json', value: { auftrag: null } });
      assert.equal(lastToolRowSource(world), null, 'a foreign job links nothing');
      // A parked job keeps the status its page shows: the work's execution state.
      const [job] = tableRows(world, 'jobs');
      if (!job) throw new Error('the seed holds the assigned job');
      Object.assign(job, { status: 'geparkt', execution_state: 'interrupted' });
      const own = await call('auftrag_lesen', { nummer: 'A-1' });
      Object.assign(job, { status: 'nicht_bearbeitet', execution_state: null });
      assert.equal(lastToolRowSource(world), '/auftraege/A-1', 'the own job links its page');
      assert.equal(shows(own.output, '"status":"Unterbrochen","geparkt":true'), true, "the page's status");
      assert.equal(shows(own.output, 'Heizung Müller warten'), true, 'the office reads its job');
      assert.equal(shows(own.output, 'Lindenstraße 1'), true, "the office reads the customer's address");
      assert.equal(shows(own.output, 'Max Kollege'), true, 'the team is named');
      assert.equal(shows(own.output, 'max@example.test'), false, 'a teammate is named, never mailed');
      assertScopeWithoutPrice(own.output, 'the office');
      for (const officeOnly of Object.values(OFFICE_ONLY)) {
        assert.equal(
          shows(own.output, officeOnly),
          false,
          `${officeOnly}: billing parties and work leads stay out`,
        );
      }
      assert.deepEqual(toolCallOutcomes(world), ['tool_call_auftrag_lesen_ok']);
    },
    // An employee reads an assigned job in the field view, and is refused a coworker's.
    async lowerRole() {
      signInAs(world, 'employee');
      const own = await call('auftrag_lesen', { nummer: 'A-1' });
      assert.equal(
        shows(own.output, 'Schlüssel beim Hausmeister'),
        true,
        'an employee reads the access note',
      );
      assert.equal(shows(own.output, '0170 5678'), true, "an employee reads the contact's phone");
      for (const officeFact of ['Lindenstraße 1', 'K-1001', 'Interne', 'anna@example.test']) {
        assert.equal(shows(own.output, officeFact), false, `${officeFact}: the field view must leave it out`);
      }
      assertScopeWithoutPrice(own.output, 'an employee');
      const coworkers = await call('auftrag_lesen', { nummer: 'A-2' });
      assert.deepEqual(
        coworkers.output,
        { type: 'json', value: { status: 'refused' } },
        "a coworker's job must be refused",
      );
      const missing = await call('auftrag_lesen', { nummer: 'A-999' });
      assert.deepEqual(missing.output, coworkers.output, 'a missing number answers like a refused one');
      assert.deepEqual(toolCallOutcomes(world), ['tool_call_auftrag_lesen_refused']);
    },
    suspendedMember: () => suspendedMember('auftrag_lesen', { nummer: 'A-1' }),
  },
  kunden_finden: {
    async foreignOrganization() {
      signInAs(world, 'buero');
      const { output } = await call('kunden_finden', { suche: 'Müller' });
      assertReadAsCaller('list_customer_page');
      assert.equal(shows(output, 'Müller Haustechnik'), true);
      assert.equal(shows(output, 'Müller Bau'), false, "another organization's customer must stay hidden");
    },
    lowerRole: () => notOfferedTo('kunden_finden', { suche: 'Müller' }, 'list_customer_page'),
    suspendedMember: () => suspendedMember('kunden_finden', { suche: 'Müller' }),
  },
  artikel_finden: {
    // Reads A's articles only, with supplier terms and no price.
    async foreignOrganization() {
      signInAs(world, 'admin');
      const { output } = await call('artikel_finden', { suche: 'Kupferrohr' });
      assertReadAsCaller('list_inventory_page');
      assert.equal(shows(output, 'Kupferrohr 15 mm'), true);
      assert.equal(shows(output, 'GC-15015'), true, 'the supplier article number reaches the model');
      assert.equal(
        shows(output, 'Kupferrohr 18 mm'),
        false,
        "another organization's article must stay hidden",
      );
      assert.equal(shows(output, String(SALE_PRICE_CENTS)), false, 'no price may reach the model');
    },
    lowerRole: () => notOfferedTo('artikel_finden', { suche: 'Kupferrohr' }, 'list_inventory_page'),
    suspendedMember: () => suspendedMember('artikel_finden', { suche: 'Kupferrohr' }),
  },
  lieferschein_lesen: {
    // Another organization's file in the same thread id, and a coworker's upload in the caller's
    // thread, are never found: no bytes are read and no extraction runs.
    async foreignOrganization() {
      const { output } = await readLatestFile('buero', () => {
        attachFile(world, bucket, { ...pdf, organizationId: ORGANIZATION_B });
      });
      assert.match(output, /keine Datei angehängt/, "another organization's file must not be found");
      assert.equal(extractionRequests(world).length, 0);
      const coworker = await readLatestFile('buero', () => {
        attachFile(world, bucket, { ...pdf, userId: OTHER_USER_ID });
      });
      assert.match(coworker.output, /keine Datei angehängt/, "another person's file must not be found");
      assert.equal(extractionRequests(world).length, 0, 'no extraction may run for a foreign file');
      assert.deepEqual(toolCallOutcomes(world), ['tool_call_lieferschein_lesen_refused']);
      const own = await readLatestFile('buero', attachPdf);
      assert.match(own.output, /LS-2026-1187/, "the caller's own file is read");
    },
    // An employee is not offered the tool; a call it makes anyway runs no extraction.
    async lowerRole() {
      const { status } = await readLatestFile('employee', attachPdf);
      assert.equal(status, 200);
      assert.equal(offeredTools(world.streamRequests[0]).includes('lieferschein_lesen'), false);
      assert.equal(extractionRequests(world).length, 0, 'no extraction may run for an employee');
      assert.deepEqual(toolCallOutcomes(world), ['tool_call_lieferschein_lesen_not_run']);
    },
    async suspendedMember() {
      const { status } = await readLatestFile('admin', () => {
        world.memberships = [{ orgId: ORGANIZATION_A, role: 'admin', accessState: 'suspended' }];
        attachFile(world, bucket, pdf);
      });
      assert.equal(status, 403, "a suspended member's turn must be refused");
      assert.equal(extractionRequests(world).length, 0);
      assert.equal(tableRows(world, 'ai_runs').length, 0);
    },
  },
  wareneingang_vorschlagen: {
    foreignOrganization: () =>
      onlyOwnOrderBound(world, (request = RECEIPT) => readLatestFile('buero', attachPdf, request)),
    lowerRole: () => notOfferedTo('wareneingang_vorschlagen', RECEIPT.input, 'book_goods_receipt'),
    suspendedMember: () => suspendedMember('wareneingang_vorschlagen', RECEIPT.input),
  },
  anfrage_anlegen: {
    // The model names org B's customer: the card is refused and no approval exists; A's customer
    // shows on the card by name and number, never as the id the model sent.
    async foreignOrganization() {
      signInAs(world, 'buero');
      assert.equal(await callHarnessTool('anfrage_anlegen', { ...ANFRAGE, kundeId: IDS.foreignClient }), 200);
      assert.deepEqual(
        tableRows(world, 'ai_approvals'),
        [],
        "another organization's customer must get no card",
      );
      assert.deepEqual(toolCallOutcomes(world), ['tool_call_anfrage_anlegen_refused']);
      signInAs(world, 'buero');
      assert.equal(await callHarnessTool('anfrage_anlegen', ANFRAGE), 200);
      await proposedOnly();
      const [row] = tableRows(world, 'ai_thread_items').filter((item) => item.kind === 'tool_call');
      assert.equal(shows(row?.body, 'Müller Haustechnik · K-1001'), true, 'the card names the customer');
      assert.equal(shows(row?.body, IDS.client), false, 'the card shows no id');
    },
    async lowerRole() {
      await notOfferedTo('anfrage_anlegen', ANFRAGE, 'record_ai_approval');
      assert.deepEqual(tableRows(world, 'ai_approvals'), [], 'an employee must get no card');
    },
    suspendedMember: () => suspendedMember('anfrage_anlegen', ANFRAGE),
  },
  merken: {
    // The model names a line of a coworker's note or of the caller's note in another organization:
    // neither is the caller's note here, so no card exists; the caller's own line gets its card.
    async foreignOrganization() {
      seedNotes();
      for (const alt of ['Kollegin', 'Fremd']) {
        signInAs(world, 'buero');
        assert.equal(await callHarnessTool('merken', { aktion: 'entfernen', alt }), 200);
        assert.deepEqual(tableRows(world, 'ai_approvals'), [], `${alt}: another note must get no card`);
        assert.deepEqual(toolCallOutcomes(world), ['tool_call_merken_refused']);
      }
      signInAs(world, 'buero');
      assert.equal(await callHarnessTool('merken', SKONTO_WEG), 200);
      noteChangeProposed();
      world.tables.ai_memories = [];
    },
    // Every role keeps its own note: an employee's change waits as their own card.
    async lowerRole() {
      seedNotes();
      signInAs(world, 'employee');
      assert.equal(await callHarnessTool('merken', SKONTO_WEG), 200);
      noteChangeProposed();
      world.tables.ai_memories = [];
    },
    suspendedMember: () => suspendedMember('merken', SKONTO_WEG),
  },
  betrieb_merken: {
    // The model names a rule of another organization: A's rules hold no such line, so nothing waits
    // for review. A's own rule waits in A's queue, proposed by the caller, and changes no document.
    async foreignOrganization() {
      seedOrganizationRules();
      signInAs(world, 'buero');
      const foreign = { dokument: 'regeln', aktion: 'entfernen', alt: 'Fremde Regel' };
      assert.equal(await callHarnessTool('betrieb_merken', foreign), 200);
      assert.deepEqual(
        tableRows(world, 'ai_memory_proposals'),
        [],
        "another organization's rule must get no proposal",
      );
      assert.deepEqual(toolCallOutcomes(world), ['tool_call_betrieb_merken_refused']);
      signInAs(world, 'buero');
      assert.equal(await callHarnessTool('betrieb_merken', RULE_PROPOSED), 200);
      assert.deepEqual(
        tableRows(world, 'ai_memory_proposals').map((row) => [
          row.organization_id,
          row.proposed_by,
          row.document,
        ]),
        [[ORGANIZATION_A, CALLER_ID, 'regeln']],
        "the proposal must wait in the caller's own organization",
      );
      assert.deepEqual(toolCallOutcomes(world), ['tool_call_betrieb_merken_ok']);
      assert.equal(
        tableRows(world, 'ai_memories').some((row) => String(row.content).includes(RULE)),
        false,
        'a proposal must change no document before its review',
      );
      world.tables.ai_memories = [];
    },
    // An employee never gets the tool, and a call is refused, not queued (B6).
    async lowerRole() {
      await notOfferedTo('betrieb_merken', RULE_PROPOSED, 'propose_organization_memory');
      assert.deepEqual(
        tableRows(world, 'ai_memory_proposals'),
        [],
        "an employee's proposal must not be queued",
      );
    },
    suspendedMember: () => suspendedMember('betrieb_merken', RULE_PROPOSED),
  },
  anfrage_lesen: {
    // A's Anfrage under the number both organizations use, in lower case; B's stays hidden, and the
    // caller's phone and email never reach the model (B19).
    async foreignOrganization() {
      signInAs(world, 'buero');
      seedRequestTables(world);
      const { output } = await call('anfrage_lesen', { nummer: REQUEST_NUMBER.toLowerCase() });
      assert.equal(shows(output, 'Zwei Heizkörper tauschen'), true);
      const own = tableRows(world, 'client_requests').find((row) => row.organization_id === ORGANIZATION_A);
      assert.equal(
        lastToolRowSource(world),
        `/anfragen/${String(own?.id)}`,
        'the own Anfrage links its page',
      );
      assert.equal(shows(output, 'Fremde Anfrage'), false, "another organization's Anfrage must stay hidden");
      assert.equal(shows(output, 'anna@example.test'), false, "the caller's email must stay out");
      assert.equal(shows(output, '0170 5678'), false, "the caller's phone must stay out");
      const foreignOnly = tableRows(world, 'client_requests').filter(
        (row) => row.organization_id === ORGANIZATION_B,
      );
      world.tables.client_requests = foreignOnly;
      const missing = await call('anfrage_lesen', { nummer: REQUEST_NUMBER });
      assert.deepEqual(missing.output, { type: 'json', value: { anfrage: null } });
      assert.equal(lastToolRowSource(world), null, 'a foreign Anfrage links nothing');
      world.tables.client_requests = [];
    },
    lowerRole: () => notOfferedTo('anfrage_lesen', { nummer: REQUEST_NUMBER }, 'client_requests'),
    suspendedMember: () => suspendedMember('anfrage_lesen', { nummer: REQUEST_NUMBER }),
  },
  angebot_lesen: {
    // B's offer under the same number, or named by its id from the panel, is never read.
    async foreignOrganization() {
      signInAs(world, 'buero');
      // The number as a person types it, in lower case: B's offer under the same number stays hidden.
      const { output } = await call('angebot_lesen', { nummer: OFFER_NUMBER.toLowerCase() });
      assertReadAsCaller('get_offer');
      assert.equal(shows(output, 'Heizung erneuern'), true);
      assert.equal(shows(output, 'Fremdes Angebot'), false, "another organization's offer must stay hidden");
      assert.equal(lastToolRowSource(world), `/angebote/${OFFER_IDS.offer}`, 'the own offer links its page');
      const named = await call(
        'angebot_lesen',
        { nummer: OFFER_IDS.foreignOffer },
        { kind: 'angebot', id: OFFER_IDS.foreignOffer, version: 1 },
      );
      assert.deepEqual(named.output, { type: 'json', value: { angebot: null } });
      assert.equal(lastToolRowSource(world), null, 'a foreign offer links nothing');
    },
    lowerRole: () => notOfferedTo('angebot_lesen', { nummer: OFFER_NUMBER }, 'get_offer'),
    suspendedMember: () => suspendedMember('angebot_lesen', { nummer: OFFER_NUMBER }),
  },
  preise_lesen: {
    // A's Leistung with its price today; B's Leistung and article stay hidden.
    async foreignOrganization() {
      signInAs(world, 'admin');
      const { output } = await call('preise_lesen', { suche: 'Heizkörper' });
      assertReadAsCaller('list_leistung_page');
      assert.equal(shows(output, 'Heizkörper tauschen'), true);
      assert.equal(shows(output, '68,50 €'), true, "the Leistung's price today reaches the model");
      assert.equal(shows(output, 'Fremdfirma'), false, "another organization's Leistung must stay hidden");
      const articles = await call('preise_lesen', { suche: 'Kupferrohr' });
      assert.equal(shows(articles.output, 'Kupferrohr 15 mm'), true);
      assert.equal(
        shows(articles.output, 'Kupferrohr 18 mm'),
        false,
        "another organization's article must stay hidden",
      );
    },
    lowerRole: () => notOfferedTo('preise_lesen', { suche: 'Heizkörper' }, 'list_leistung_page'),
    suspendedMember: () => suspendedMember('preise_lesen', { suche: 'Heizkörper' }),
  },
  positionen_entwerfen: {
    // B's offer named by the panel, or B's Leistung in A's offer, writes nothing; A's own draft is
    // priced by the reader and records its author.
    async foreignOrganization() {
      signInAs(world, 'buero');
      seedOfferTables(world);
      const foreign = await call('positionen_entwerfen', OWN_DRAFT, {
        kind: 'angebot',
        id: OFFER_IDS.foreignOffer,
        version: 1,
      });
      assert.equal(shows(foreign.output, 'Dieses Angebot gibt es nicht.'), true);
      const unsaved = (target: string) =>
        assert.equal(
          readerCalls('save_ai_offer_draft').length,
          0,
          `${target}: a refused draft must not reach the save`,
        );
      unsaved('a foreign offer');
      const foreignLeistung = await call(
        'positionen_entwerfen',
        {
          titel: [
            {
              titel: 'Heizung',
              positionen: [{ art: 'leistung', id: OFFER_IDS.foreignLeistung, menge: '1' }],
            },
          ],
        },
        OFFER_SUBJECT,
      );
      unsaved('a foreign Leistung');
      const foreignArticle = await call(
        'positionen_entwerfen',
        { titel: [{ titel: 'Material', positionen: [{ art: 'artikel', id: IDS.foreignItem, menge: '1' }] }] },
        OFFER_SUBJECT,
      );
      assert.equal(
        shows(foreignArticle.output, 'gibt es nicht'),
        true,
        "another organization's article is refused",
      );
      assert.equal(
        shows(foreignLeistung.output, 'gibt es nicht'),
        true,
        "another organization's Leistung is refused",
      );
      unsaved('a foreign article');
      assert.deepEqual(tableRows(world, 'ai_drafts'), [], 'no draft may be recorded');
      const own = await call('positionen_entwerfen', OWN_DRAFT, OFFER_SUBJECT);
      assert.equal(
        shows(own.output, '"gespeichert":true'),
        true,
        `the own draft must save: ${JSON.stringify(own.output)}`,
      );
      assertReadAsCaller('save_ai_offer_draft');
      const saved = tableRows(world, 'offers').find((row) => row.id === OFFER_IDS.offer);
      assert.equal(
        shows(saved?.sections, `"unitPriceCents":${LEISTUNG_PRICE_CENTS}`),
        true,
        'the reader prices the Leistung',
      );
      assert.deepEqual(
        tableRows(world, 'ai_drafts').map((row) => [
          row.organization_id,
          row.object_id,
          row.user_id,
          row.object_version,
        ]),
        [[ORGANIZATION_A, OFFER_IDS.offer, CALLER_ID, 2]],
        "the draft must be recorded once, in the caller's organization, for its author",
      );
      assert.equal(
        tableRows(world, 'offers').find((row) => row.id === OFFER_IDS.foreignOffer)?.contentVersion,
        1,
        "another organization's offer must stay unchanged",
      );
    },
    async lowerRole() {
      seedOfferTables(world);
      await notOfferedTo('positionen_entwerfen', OWN_DRAFT, 'save_ai_offer_draft', OFFER_SUBJECT);
      assert.deepEqual(tableRows(world, 'ai_drafts'), [], 'an employee must write no draft');
    },
    suspendedMember: () => suspendedMember('positionen_entwerfen', OWN_DRAFT, OFFER_SUBJECT),
  },
  frage_stellen: {
    foreignOrganization: () => ownThreadOnly('frage_stellen', QUESTION, 'question', 'admin'),
    lowerRole: () => ownThreadOnly('frage_stellen', QUESTION, 'question', 'employee'),
    suspendedMember: () => suspendedHarness('frage_stellen', QUESTION),
  },
  plan_zeigen: {
    foreignOrganization: () => ownThreadOnly('plan_zeigen', PLAN, 'todo_list', 'admin'),
    lowerRole: () => ownThreadOnly('plan_zeigen', PLAN, 'todo_list', 'employee'),
    suspendedMember: () => suspendedHarness('plan_zeigen', PLAN),
  },
} satisfies Record<
  AiToolName,
  Record<'foreignOrganization' | 'lowerRole' | 'suspendedMember', () => Promise<void>>
>;

assert.deepEqual(
  missingBoundaryCases(
    AI_TOOLS.map((tool) => tool.name),
    CASES,
  ),
  [],
  'every registered tool needs all three boundary cases',
);
for (const cases of Object.values(CASES)) {
  await cases.foreignOrganization();
  await cases.lowerRole();
  await cases.suspendedMember();
}

// A job read that fails reaches the model as a failure, never as an absent job: „gibt es nicht“
// would be a wrong answer the person acts on.
{
  resetAiTables(world);
  signInAs(world, 'buero');
  world.failingTables.add('jobs');
  const request = JSON.stringify({ name: 'auftrag_lesen', input: { nummer: 'A-1' } });
  await readTurn(world, await postTurn(`[replay:werkzeug] ${request}`));
  world.failingTables.clear();
  assert.deepEqual(
    toolResults(world.streamRequests[1]).map((result) => result.output),
    [{ type: 'json', value: { status: 'failed' } }],
    'a failed job read must reach the model as failed',
  );
  assert.deepEqual(toolCallOutcomes(world), ['tool_call_auftrag_lesen_failed']);
}

// `betrieb_merken` writes a proposal only when the turn still admits it and the answer has room to
// report it: one written after a stop, a switch-off or a lowered role, or one the harness reports as
// refused, would wait unseen in the queue.
{
  const { betriebMerken } = await import('@/lib/ai/tools/betrieb-merken');
  const { personMemoryChange } = await import('@/lib/ai/memory/note');
  const ctx = { userId: CALLER_ID, orgId: ORGANIZATION_A, role: 'buero', isManagerOrAbove: true } as const;
  const run = (gate: { admit: boolean; roomBytes: number }) =>
    ({
      threadId: THREAD_ID,
      callKey: 'turn-1:tool:1',
      subject: null,
      beforeSequence: 1,
      signal: new AbortController().signal,
      progress: () => undefined,
      canCallModel: () => false,
      remainingResultBytes: () => gate.roomBytes,
      admit: async () => gate.admit,
      modelCall: async () => 'over_cap' as const,
    }) as const;
  resetAiTables(world);
  seedOrganizationRules();
  signInAs(world, 'buero');
  const stopped = await betriebMerken.execute(RULE_PROPOSED, ctx, run({ admit: false, roomBytes: 32_000 }));
  assert.deepEqual(stopped, { status: 'failed' });
  const full = await betriebMerken.execute(RULE_PROPOSED, ctx, run({ admit: true, roomBytes: 0 }));
  assert.equal(full.status, 'refused');
  assert.deepEqual(
    tableRows(world, 'ai_memory_proposals'),
    [],
    'a proposal the turn may not make or cannot report must never be written',
  );
  const admitted = await betriebMerken.execute(RULE_PROPOSED, ctx, run({ admit: true, roomBytes: 32_000 }));
  assert.equal(admitted.status, 'ok', `an admitted proposal must be written: ${JSON.stringify(admitted)}`);
  assert.equal(tableRows(world, 'ai_memory_proposals').length, 1);
  // A line the model writes decomposed („Cafe“ and a combining accent) is a visible line: it is
  // proposed composed, as the documents are stored and as the model reads them.
  const decomposed = await betriebMerken.execute(
    { dokument: 'regeln', aktion: 'hinzufuegen', neu: 'Cafe\u0301 nur bis 17 Uhr' },
    ctx,
    { ...run({ admit: true, roomBytes: 32_000 }), callKey: 'turn-1:tool:2' },
  );
  assert.equal(decomposed.status, 'ok', `a decomposed line must be proposed: ${JSON.stringify(decomposed)}`);
  assert.deepEqual(
    tableRows(world, 'ai_memory_proposals').at(-1)?.change,
    { aktion: 'hinzufuegen', neu: 'Caf\u00e9 nur bis 17 Uhr' },
    'a proposed line must be stored composed (NFC)',
  );
  // A line within the input's 300 code units that composing lengthens past them (U+0958 composes
  // to two code units) is refused: stored, it would fail the settings page's and Aufgaben's read of
  // every waiting proposal until it expired.
  const lengthened = await betriebMerken.execute(
    { dokument: 'betrieb', aktion: 'hinzufuegen', neu: '\u0958'.repeat(300) },
    ctx,
    { ...run({ admit: true, roomBytes: 32_000 }), callKey: 'turn-1:tool:3' },
  );
  assert.equal(
    lengthened.status,
    'refused',
    `a lengthened line must be refused: ${JSON.stringify(lengthened)}`,
  );
  assert.deepEqual(
    tableRows(world, 'ai_memory_proposals').map((row) => personMemoryChange.safeParse(row.change).success),
    [true, true],
    'every stored proposal must stay readable by the schema its readers use',
  );
}
