import { expect, mock, test } from 'bun:test';
import { resolve } from 'node:path';
import { toJSONSchema } from 'zod';

import type { ActionContext } from '@/lib/org/action-context';
import { aiToolSchemaProblems, missingBoundaryCases } from '@/lib/testing/ai-tool-walk';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// Tier 2 registry walks for WerkFlow KI's tools (B2, B3, B5 and B6 of
// werk-flow/werkflow-planning#20). The tools' readers are server-only; the stub lets the unit tier load them.
mock.module('server-only', () => ({}));
const { AI_TOOLS, aiToolsFor } = await import('@/lib/ai/tools/registry');
const { defineTool } = await import('@/lib/ai/tools/define-tool');

type Defined = ReturnType<typeof defineTool>;

const walked = (tools: readonly Defined[]) =>
  Promise.all(
    tools.map(async (tool) => ({
      ...tool,
      inputJsonSchema: toJSONSchema(tool.inputSchema, { io: 'input' }),
    })),
  );

function planted(input: z.ZodType, ran: string[] = []): Defined {
  return defineTool({
    name: 'geplant',
    label: 'Geplant',
    description: 'Ein Werkzeug nur für diesen Test.',
    input,
    roles: ['admin'],
    control: 'read',
    audit: 'ledger',
    idempotency: 'not_needed',
    dataClasses: ['work'],
    writesMemory: false,
    async execute() {
      ran.push('geplant');
      return { status: 'ok', value: null };
    },
  });
}

/** A planted tool reads no thread and calls no model. */
const run = {
  threadId: '40000000-0000-4000-8000-000000000001',
  callKey: '41000000-0000-4000-8000-000000000001:tool:1',
  subject: null,
  beforeSequence: 1,
  signal: new AbortController().signal,
  progress: () => undefined,
  canCallModel: () => false,
  remainingResultBytes: () => 0,
  admit: async () => false,
  modelCall: async () => 'over_cap' as const,
};

const caller = (role: ActionContext['role']): ActionContext => ({
  userId: '30000000-0000-4000-8000-000000000001',
  orgId: '20000000-0000-4000-8000-00000000000a',
  role,
  isManagerOrAbove: role !== 'employee',
});

test('every tool takes a closed, capped input without an organization, user, membership or role key', async () => {
  expect(aiToolSchemaProblems(await walked(AI_TOOLS))).toEqual([]);
});

test('the schema walk fails on a planted tool with an organizationId input, an open object or an uncapped string', async () => {
  const identity = planted(z.strictObject({ organizationId: uuidSchema, suche: z.string().max(10) }));
  expect(aiToolSchemaProblems(await walked([identity]))).toEqual([
    'geplant: input.organizationId names an identity',
  ]);
  const uncapped = planted(z.strictObject({ suche: z.string(), orte: z.array(z.string().max(10)) }));
  expect(aiToolSchemaProblems(await walked([uncapped]))).toEqual([
    'geplant: input.suche has no length cap',
    'geplant: input.orte has no item cap',
  ]);
  const open = planted(z.object({ suche: z.string().max(10) }));
  expect(aiToolSchemaProblems(await walked([open]))).toEqual(['geplant: input takes keys it does not name']);
  const loose = planted(z.strictObject({ wert: z.unknown() }));
  expect(aiToolSchemaProblems(await walked([loose]))).toEqual(['geplant: input.wert accepts any value']);
  const bare = planted(z.string().max(10));
  expect(aiToolSchemaProblems(await walked([bare]))).toEqual(['geplant: input is no object']);
});

test('the boundary walk fails on a planted tool without its foreign-organization, lower-role and suspended-member cases', () => {
  expect(missingBoundaryCases(['geplant'], {})).toEqual([
    'geplant: no foreignOrganization boundary case',
    'geplant: no lowerRole boundary case',
    'geplant: no suspendedMember boundary case',
  ]);
  const run = async () => undefined;
  expect(
    missingBoundaryCases(['geplant'], {
      geplant: { foreignOrganization: run, lowerRole: run, suspendedMember: run },
    }),
  ).toEqual([]);
});

test('every tool with a tool row says what it does while it runs', () => {
  const rowTools = AI_TOOLS.filter((tool) => !tool.shows);
  expect(rowTools.length).toBeGreaterThan(0);
  expect(rowTools.filter((tool) => !tool.doing).map((tool) => tool.name)).toEqual([]);
});

test('the model summarizes job results the chat already lists', () => {
  expect(AI_TOOLS.find((tool) => tool.name === 'auftraege_finden')?.description).toContain(
    'Fasse sie kurz zusammen, ohne sie aufzuzählen.',
  );
});

test('read checks name their subject', () => {
  for (const tool of AI_TOOLS)
    if (tool.control === 'read' && !tool.shows) expect(tool.label).not.toMatch(/ (lesen|finden)$/);
});

test('a running read names its object from a readable input, and says what it does for a bare id or none', () => {
  const doing = (name: string, input: unknown) => AI_TOOLS.find((tool) => tool.name === name)?.doing?.(input);
  expect(doing('auftrag_lesen', { nummer: 'AUF-2026-0138' })).toBe('Liest Auftrag AUF-2026-0138');
  // The panel names its job by id: a person never reads it.
  expect(doing('auftrag_lesen', { nummer: '30000000-0000-4000-8000-000000000001' })).toBe(
    'Liest den Auftrag',
  );
  expect(doing('kunden_finden', { suche: 'Hoffmann' })).toBe('Sucht Kunden zu „Hoffmann“');
  expect(doing('auftraege_finden', { suche: 'Wärmepumpe' })).toBe('Sucht Aufträge zu „Wärmepumpe“');
  expect(doing('auftraege_finden', { bereich: 'ohne_termin' })).toBe('Sucht Aufträge ohne Termin');
  expect(doing('auftraege_finden', {})).toBe('Sucht offene Aufträge');
  expect(doing('lieferschein_lesen', { datei: 1 })).toBe('Liest den Lieferschein');
  expect(doing('auftrag_lesen', { nummer: '' }), 'an input that does not parse names nothing').toBeNull();
});

test('a tool refuses a role it does not serve and an input with an extra key before its reader runs', async () => {
  const ran: string[] = [];
  const tool = planted(z.strictObject({ suche: z.string().max(10) }), ran);
  expect(await tool.execute({ suche: 'Rohr' }, caller('employee'), run)).toEqual({ status: 'refused' });
  expect(
    await tool.execute({ suche: 'Rohr', organizationId: caller('admin').orgId }, caller('admin'), run),
  ).toEqual({
    status: 'refused',
  });
  expect(ran).toEqual([]);
  expect(await tool.execute({ suche: 'Rohr' }, caller('admin'), run)).toEqual({ status: 'ok', value: null });
});

test('an employee gets the job, harness and own memory tools; customers, articles, Lieferscheine and the organization memory stay with Admin and Büro (B6)', () => {
  const names = (role: ActionContext['role']) => aiToolsFor(role).map((tool) => tool.name);
  expect(names('employee')).toEqual([
    'auftraege_finden',
    'auftrag_lesen',
    'frage_stellen',
    'plan_zeigen',
    'merken',
  ]);
  expect(names('buero')).toEqual([
    'auftraege_finden',
    'auftrag_lesen',
    'kunden_finden',
    'artikel_finden',
    'lieferschein_lesen',
    'wareneingang_vorschlagen',
    'anfrage_anlegen',
    'anfrage_lesen',
    'angebot_lesen',
    'preise_lesen',
    'positionen_entwerfen',
    'frage_stellen',
    'plan_zeigen',
    'merken',
    'betrieb_merken',
  ]);
  expect(names('admin')).toEqual(names('buero'));
  // The memory writes are the tools B10 removes from a tainted turn, and they only propose: a person's
  // change waits for its card, an organization's for its review by Admin or Büro.
  expect(AI_TOOLS.filter((tool) => tool.writesMemory).map((tool) => [tool.name, tool.control])).toEqual([
    ['merken', 'confirm'],
    ['betrieb_merken', 'draft'],
  ]);
});

test('a change asks first or is a draft: a confirm tool runs under its approval, a draft under its call, each into its history (B7, B20)', () => {
  const IDEMPOTENCY = { read: 'not_needed', confirm: 'approval_key', draft: 'call_key' } as const;
  for (const tool of AI_TOOLS) {
    expect([tool.name, tool.approved !== undefined, tool.idempotency, tool.audit]).toEqual([
      tool.name,
      tool.control === 'confirm',
      IDEMPOTENCY[tool.control],
      tool.control === 'read' ? 'ledger' : 'domain_history',
    ]);
  }
  expect(AI_TOOLS.filter((tool) => tool.control !== 'read').map((tool) => tool.name)).toEqual([
    'wareneingang_vorschlagen',
    'anfrage_anlegen',
    'positionen_entwerfen',
    'merken',
    'betrieb_merken',
  ]);
});

// The tools' boundary cases and the injection replays need module mocks for identity, the database
// and `after()`, which would leak into other test files; each fixture runs in its own process.
async function runFixture(name: string): Promise<void> {
  const child = Bun.spawn([process.execPath, resolve(import.meta.dir, `../../testing/fixtures/${name}.ts`)], {
    cwd: resolve(import.meta.dir, '../../..'),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
}

test('every tool refuses a foreign organization, a lower role and a suspended member through the real turn path', async () => {
  await runFixture('ai-tool-boundaries');
});

test("the start's questions read only the caller's organization and work, and the Anfrage card only for the office", async () => {
  await runFixture('ki-starter-boundaries');
});

test('poisoned record text reaches the model labelled, and the turn then has no write or memory tool', async () => {
  await runFixture('ai-tool-injection');
});

test("a panel's message names its job by id alone, and the model loads the job through its read tool (B8)", async () => {
  await runFixture('ai-turn-subject');
});

test('a WerkFlow KI change runs once, only as its approving author, and never denied, expired, changed or replayed', async () => {
  await runFixture('ai-approvals');
});

test("an approved receipt's Lieferschein is copied for the booking to file, and a change that did not run keeps no copy", async () => {
  await runFixture('ai-receipt-original');
});

test("an offer draft writes only onto the editor's version, prices only from the reader, answers a repeat once, and sets no price or recipient the offer asks for", async () => {
  await runFixture('ai-offer-draft');
});
