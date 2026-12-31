// Rule test: what every WerkFlow KI turn sends before the thread stays under one ceiling per role
// (check 2 of werk-flow/werkflow-planning#20). Below it a change is free. At it, something goes.
import { expect, mock, test } from 'bun:test';

import { type AiContext, type AiThreadMessage, buildAiContext, serializedInput } from '@/lib/ai/context';
import { AI_TURN_LIMITS, inputTokenCeiling } from '@/lib/ai/limits';
import { ORGANIZATION_MEMORY_CAP_BYTES, PERSON_MEMORY_CAP_BYTES } from '@/lib/ai/memory/note';
import { ROLE_LABELS, isOrgRole, type OrgRole } from '@/lib/roles';

// The registry's readers are server-only; the stub lets the unit tier load them.
mock.module('server-only', () => ({}));
const { aiToolsFor } = await import('@/lib/ai/tools/registry');

/** The bytes a turn has for its prompt, tools, memory and thread (lib/ai/turn.ts); its tool results keep the rest. */
const { maxInputTokens, maxToolResultBytes, toolFramingBytes, maxMessageCharacters } = AI_TURN_LIMITS.chat;
const TURN_BYTES = maxInputTokens - maxToolResultBytes - toolFramingBytes;

/**
 * The bytes that stay for the thread when every memory is full. The thread drops its oldest
 * messages past them, so a larger context makes WerkFlow KI forget the conversation sooner.
 */
const THREAD_BYTES: Readonly<Record<OrgRole, { bytes: number; reason: string }>> = {
  admin: { bytes: 4_000, reason: 'the last question and its answer stay beside the office’s many tools' },
  buero: { bytes: 4_000, reason: 'the last question and its answer stay beside the office’s many tools' },
  employee: {
    bytes: 9_000,
    reason: 'a message of ordinary sentences fits at the longest length, umlauts included',
  },
};
const ROLES = Object.keys(ROLE_LABELS).filter(isOrgRole);

/**
 * A note longer than each memory's cap, so the builder cuts it there. The input escapes a note twice,
 * so its line breaks and quotes count more than their bytes: three in each 50 bytes here. No ceiling
 * holds for a note with more of them: older messages drop earlier, and next to a message near the
 * turn's cap the input can be too large.
 */
const NOTE = '- "Haus 10": Heizung im Keller, Zugang über Hof.\n'.repeat(100);

type Turn = { padding?: number; thread?: readonly AiThreadMessage[]; inputTokenCap?: number };
/** The role's context with every memory full. `padding` adds that many bytes to a tool's description. */
function contextOf(
  role: OrgRole,
  { padding = 0, thread = [], inputTokenCap = Infinity }: Turn = {},
): Promise<AiContext> {
  const tools = aiToolsFor(role).map((tool, index) =>
    index === 0 ? { ...tool, description: tool.description + 'x'.repeat(padding) } : tool,
  );
  return buildAiContext({
    tools,
    thread,
    inputTokenCap,
    organizationMemory: { betrieb: NOTE, regeln: NOTE },
    personMemory: NOTE,
  });
}

/** The input as the builder counts it against the turn's cap. */
const sizeOf = (context: AiContext): number => inputTokenCeiling(serializedInput(context, context.messages));

/** What is wrong with a role's context; null when it stays under the ceiling. */
function ceilingProblem(role: OrgRole, context: AiContext): string | null {
  const { bytes: thread, reason } = THREAD_BYTES[role];
  const ceiling = TURN_BYTES - thread;
  const total = sizeOf(context);
  if (total <= ceiling) return null;
  const prompt = Buffer.byteLength(context.instructions, 'utf8');
  const tools = Buffer.byteLength(context.toolDefinitions, 'utf8');
  return (
    `The ${role} context has ${total} bytes (prompt ${prompt}, tools ${tools}, memory ${total - prompt - tools}), ` +
    `${total - ceiling} over its ceiling of ${ceiling}. The thread keeps ${thread} bytes so that ${reason}. ` +
    `Shorten or remove a tool or a text.`
  );
}

test.each(ROLES)('the context of %s leaves the thread its room', async (role) => {
  const context = await contextOf(role);
  // A context measured without its tools or memories would pass unseen.
  expect(context.tools.length).toBeGreaterThan(0);
  const memory = context.messages.map(({ content }) => inputTokenCeiling(JSON.stringify(content)));
  expect(memory).toHaveLength(2);
  expect(memory[0]).toBeGreaterThan(2 * ORGANIZATION_MEMORY_CAP_BYTES);
  expect(memory[1]).toBeGreaterThan(PERSON_MEMORY_CAP_BYTES);
  expect(ceilingProblem(role, context)).toBeNull();
});

test.each(ROLES)(
  'at the ceiling of %s a full thread keeps its last question and answer, and one byte more drops them',
  async (role) => {
    const fixed = sizeOf(await contextOf(role));
    const padding = TURN_BYTES - THREAD_BYTES[role].bytes - fixed;
    const threadOf = (answer: string): AiThreadMessage[] => [
      { role: 'user', text: 'Welche Aufträge sind morgen fällig?' },
      { role: 'assistant', text: answer },
      { role: 'user', text: 'Und wer fährt hin?' },
    ];
    const shortest = sizeOf(await contextOf(role, { thread: threadOf('x') })) - fixed;
    const thread = threadOf('x'.repeat(THREAD_BYTES[role].bytes - shortest + 1));
    const messagesAt = async (extra: number) => {
      const context = await contextOf(role, { padding: padding + extra, thread, inputTokenCap: TURN_BYTES });
      return context.messages.slice(2).map(({ content }) => content);
    };
    const texts = thread.map(({ text }) => text);
    expect(await messagesAt(0)).toEqual(texts);
    expect(await messagesAt(1)).toEqual(texts.slice(2));
    expect(ceilingProblem(role, await contextOf(role, { padding }))).toBeNull();
    expect(ceilingProblem(role, await contextOf(role, { padding: padding + 1 }))).toContain(
      '1 over its ceiling',
    );
  },
);

test('a message of ordinary sentences at the longest length fits the field worker’s thread', async () => {
  const sentence =
    '- Für Müller & Söhne gilt: Rückruf vor 9 Uhr, Schlüssel für die Heizungsräume beim Hausmeister.\n';
  const text = sentence.repeat(maxMessageCharacters).slice(0, maxMessageCharacters);
  const withMessage = sizeOf(await contextOf('employee', { thread: [{ role: 'user', text }] }));
  expect(withMessage - sizeOf(await contextOf('employee'))).toBeLessThanOrEqual(THREAD_BYTES.employee.bytes);
});
