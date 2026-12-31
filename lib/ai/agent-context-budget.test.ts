// Rule test: what every WerkFlow KI turn sends before the thread stays under one ceiling per role
// (check 2 of werk-flow/werkflow-planning#20). Below it a change is free. At it, something goes.
import { expect, mock, test } from 'bun:test';

import { buildAiContext } from '@/lib/ai/context';
import { AI_TURN_LIMITS } from '@/lib/ai/limits';
import { ORGANIZATION_MEMORY_CAP_BYTES, PERSON_MEMORY_CAP_BYTES } from '@/lib/ai/memory/note';
import { AI_SYSTEM_PROMPT } from '@/lib/ai/prompt/system-prompt';
import { ROLE_LABELS, isOrgRole, type OrgRole } from '@/lib/roles';

// The registry's readers are server-only; the stub lets the unit tier load them.
mock.module('server-only', () => ({}));
const { aiToolsFor } = await import('@/lib/ai/tools/registry');

/** The bytes a turn has for its prompt, tools, memory and thread; its tool results keep the rest. */
const { maxInputTokens, maxToolResultBytes, toolFramingBytes } = AI_TURN_LIMITS.chat;
const TURN_BYTES = maxInputTokens - maxToolResultBytes - toolFramingBytes;

/**
 * The bytes that stay for the thread when every memory is full. The thread drops its oldest
 * messages past them, so a larger context makes WerkFlow KI forget the conversation sooner.
 */
const THREAD_BYTES: Readonly<Record<OrgRole, { bytes: number; reason: string }>> = {
  admin: { bytes: 4_000, reason: 'the last question and its answer stay beside the office’s many tools' },
  buero: { bytes: 4_000, reason: 'the last question and its answer stay beside the office’s many tools' },
  employee: { bytes: 9_000, reason: 'the longest message a person may send fits, umlauts included' },
};

type ContextSizes = { systemPrompt: number; tools: number; organizationMemory: number; personMemory: number };

const bytes = (text: string): number => Buffer.byteLength(text, 'utf8');

/** The most a memory adds, as the model reads it: notes at the cap that JSON or NFC lengthens. */
async function largestMemory(
  cap: number,
  memory: (note: string) => Partial<Parameters<typeof buildAiContext>[0]>,
): Promise<number> {
  const contexts = await Promise.all(
    ['x', 'x\n', '"', '\\', '\uFB2C'].map((unit) =>
      buildAiContext({
        tools: [],
        thread: [{ role: 'user', text: 'Hallo' }],
        inputTokenCap: Infinity,
        ...memory(unit.repeat(Math.floor(cap / bytes(unit)))),
      }),
    ),
  );
  return Math.max(
    ...contexts.map(({ messages: [first] }) =>
      typeof first?.content === 'string' ? bytes(first.content) : 0,
    ),
  );
}

async function contextSizes(role: OrgRole): Promise<ContextSizes> {
  const context = await buildAiContext({ tools: aiToolsFor(role), thread: [], inputTokenCap: 0 });
  return {
    systemPrompt: bytes(AI_SYSTEM_PROMPT),
    tools: bytes(context.toolDefinitions),
    // Both organization documents at their cap.
    organizationMemory: await largestMemory(ORGANIZATION_MEMORY_CAP_BYTES, (note) => ({
      organizationMemory: { betrieb: note, regeln: note },
    })),
    personMemory: await largestMemory(PERSON_MEMORY_CAP_BYTES, (personMemory) => ({ personMemory })),
  };
}

/** What is wrong with a role's context; null when it stays under the ceiling. */
function ceilingProblem(role: OrgRole, sizes: ContextSizes): string | null {
  const { bytes: thread, reason } = THREAD_BYTES[role];
  const ceiling = TURN_BYTES - thread;
  const total = Object.values(sizes).reduce((sum, size) => sum + size, 0);
  if (total <= ceiling) return null;
  const parts = Object.entries(sizes).map(([part, size]) => `${part} ${size}`);
  return (
    `The ${role} context has ${total} bytes (${parts.join(', ')}), ${total - ceiling} over its ceiling of ` +
    `${ceiling}. The thread keeps ${thread} bytes so that ${reason}. Shorten or remove a tool or a text.`
  );
}

const ROLES = Object.keys(ROLE_LABELS).filter(isOrgRole);

test.each(ROLES)('the context of %s leaves the thread its room', async (role) => {
  const sizes = await contextSizes(role);
  // A part that measures nothing would raise the ceiling unseen.
  for (const [part, size] of Object.entries(sizes)) expect(size, part).toBeGreaterThan(400);
  expect(ceilingProblem(role, sizes)).toBeNull();
});

test('the ceiling holds to the byte, and a change of any part counts', () => {
  const at = (role: OrgRole): ContextSizes => ({
    systemPrompt: 1_000,
    tools: TURN_BYTES - THREAD_BYTES[role].bytes - 3_000,
    organizationMemory: 1_000,
    personMemory: 1_000,
  });
  for (const role of ROLES) {
    const sizes = at(role);
    expect(ceilingProblem(role, sizes)).toBeNull();
    for (const grown of [
      { ...sizes, systemPrompt: sizes.systemPrompt + 1 },
      { ...sizes, tools: sizes.tools + 1 },
      { ...sizes, organizationMemory: sizes.organizationMemory + 1 },
      { ...sizes, personMemory: sizes.personMemory + 1 },
    ])
      expect(ceilingProblem(role, grown)).toContain(`The ${role} context has`);
  }
});
