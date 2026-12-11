import { type JSONValue, type ModelMessage, type ToolResultPart, asSchema } from 'ai';

import { inputTokenCeiling } from '@/lib/ai/limits';
import {
  ORGANIZATION_DOCUMENTS,
  ORGANIZATION_MEMORY_CAP_BYTES,
  PERSON_MEMORY_CAP_BYTES,
} from '@/lib/ai/memory/note';
import type { OrganizationMemory } from '@/lib/ai/memory/organization-memory';
import { AI_SYSTEM_PROMPT } from '@/lib/ai/prompt/system-prompt';
import type { AiSubject } from '@/lib/ai/subject';
import type { AiTool } from '@/lib/ai/tools/define-tool';

// The one context builder of WerkFlow KI (B8 and B18 of
// werk-flow/werkflow-planning#20). It decides what the model reads, in the
// order the provider caches it: the system prompt and the tools, then the
// organization memory, the person memory, and the thread. The system prompt
// is the public constant and nothing else. Text that neither the person nor
// WerkFlow wrote (documents, file names, record free text, memory) reaches the
// model only as an `UntrustedText`, labelled with its source and JSON-encoded,
// inside a tool result or, for the person's note, a WerkFlow message before
// the thread, so it never speaks as the system or the person.

/** Where untrusted text came from: the label the model reads beside it. */
type UntrustedSource = 'document' | 'file_name' | 'record_text' | 'organization_memory' | 'person_memory';

// Module-private: only this module can read the text out, so untrusted text
// cannot become a system prompt or a person's message anywhere else.
const TEXT: unique symbol = Symbol('untrusted text');

/** Text from outside the conversation, cleaned and labelled; it reads only as a tool result. */
export type UntrustedText = { readonly source: UntrustedSource; readonly [TEXT]: string };

/**
 * The characters a person cannot see, each a known way to hide instructions
 * in text: zero-width and other default-ignorable characters, which include
 * Unicode tags and variation selectors, the bidirectional controls, and the
 * control characters other than tab and line breaks.
 */
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Bidi_Control}\p{Cc}]/gu;
const VISIBLE_CONTROLS = new Set(['\t', '\n', '\r']);

/**
 * Text as a person sees it: without invisible characters, then NFC-normalized,
 * so a mark a removed character separated still composes. NFC, not NFKC, so
 * trade notation such as ½" and m² keeps its meaning.
 */
function visibleText(text: string): string {
  return text.replace(INVISIBLE, (char) => (VISIBLE_CONTROLS.has(char) ? char : '')).normalize('NFC');
}

/** Whether text reaches the model exactly as written: no invisible character and already NFC. */
export function isVisibleText(text: string): boolean {
  return visibleText(text) === text;
}

/** Whether a message holds text a person can see: one without it would reach the model empty. */
export function hasVisibleText(text: string): boolean {
  return visibleText(text).trim().length > 0;
}

/** Untrusted text from `source`, cleaned before anything can read it. */
function untrustedText(source: UntrustedSource, text: string): UntrustedText {
  return { source, [TEXT]: visibleText(text) };
}

/** A record's free text as a tool returns it: labelled `record_text`, or null when the field is empty. */
export function recordText(text: string | null): UntrustedText | null {
  return text ? untrustedText('record_text', text) : null;
}

/** A field the quarantined extractor read from a document (B9): labelled `document`, or null when empty. */
export function documentText(text: string | null): UntrustedText | null {
  return text ? untrustedText('document', text) : null;
}

/**
 * A tool's result: values the tool itself controls (ids, numbers, codes,
 * dates, links) as plain values, and every text a person typed into a record
 * as `UntrustedText`.
 */
export type ToolValue =
  | string
  | number
  | boolean
  | null
  | UntrustedText
  | readonly ToolValue[]
  | { readonly [key: string]: ToolValue };

function isUntrustedText(value: ToolValue): value is UntrustedText {
  return typeof value === 'object' && value !== null && TEXT in value;
}

function serializedToolValue(value: ToolValue): JSONValue {
  if (value === null || typeof value !== 'object') return value;
  if (isUntrustedText(value)) return { source: value.source, text: value[TEXT] };
  if (Array.isArray(value)) return value.map(serializedToolValue);
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, serializedToolValue(entry)]));
}

/** Whether a tool's result carries untrusted text: reading it taints the turn (B10). */
export function carriesUntrustedText(value: ToolValue): boolean {
  if (value === null || typeof value !== 'object') return false;
  if (isUntrustedText(value)) return true;
  return (Array.isArray(value) ? value : Object.values(value)).some(carriesUntrustedText);
}

/**
 * A tool's output: JSON in which each untrusted text sits beside its source
 * label. Typed as the SDK's tool-result output, so its text has no typed path
 * into the system prompt or a message.
 */
export function untrustedToolOutput(value: ToolValue): ToolResultPart['output'] {
  return { type: 'json', value: serializedToolValue(value) };
}

/** A tool result's bytes as the model reads it: what the turn counts against `maxToolResultBytes`. */
export function toolResultBytes(value: ToolValue): number {
  return Buffer.byteLength(JSON.stringify(serializedToolValue(value)), 'utf8');
}

/** One saved message of the thread: the person's own words or an earlier answer. */
export type AiThreadMessage = { role: 'user' | 'assistant'; text: string };

export type AiContext = {
  instructions: string;
  /** The caller's role's tools (lib/ai/tools/registry.ts); each step offers them or fewer. */
  tools: readonly AiTool[];
  /** The tool definitions as the model reads them: their share of the input. */
  toolDefinitions: string;
  messages: ModelMessage[];
};

/** A tool set's definitions as the provider sends them, sorted by name so equal sets measure equal. */
async function serializedToolDefinitions(tools: readonly AiTool[]): Promise<string> {
  const definitions = await Promise.all(
    tools
      .toSorted((left, right) => left.name.localeCompare(right.name))
      .map(async (tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: await asSchema(tool.inputSchema).jsonSchema,
      })),
  );
  return JSON.stringify(definitions);
}

/** The input a model step sends, serialized: what its input token bound is taken of. */
export function serializedInput(
  context: Pick<AiContext, 'instructions' | 'toolDefinitions'>,
  messages: readonly ModelMessage[],
): string {
  return JSON.stringify([context.instructions, messages]) + context.toolDefinitions;
}

/**
 * What the model reads of the page object a message names (B8): a sentence
 * WerkFlow wrote around the object's id, never a text of the page. Only this
 * turn's message carries it; the saved message holds the person's words alone.
 */
function subjectNote(subject: AiSubject): string {
  return subject.kind === 'auftrag'
    ? `(WerkFlow: Die Person hat den Auftrag mit der ID ${subject.id} geöffnet. Lies ihn mit auftrag_lesen und dieser ID als nummer.)`
    : `(WerkFlow: Die Person hat das Angebot mit der ID ${subject.id} geöffnet. Lies es mit angebot_lesen und dieser ID als nummer; positionen_entwerfen schreibt in dieses Angebot.)`;
}

/**
 * A note as the model reads it, JSON-escaped and normalized, within `cap`
 * whatever its characters: a note of quotes or of characters NFC expands is
 * cut there, and `cut` says so.
 */
function cappedNote(
  source: UntrustedSource,
  note: string,
  cap: number,
): { text: UntrustedText; cut: boolean } {
  let text = '';
  let bytes = 0;
  for (const char of visibleText(note)) {
    bytes += Buffer.byteLength(JSON.stringify(char), 'utf8') - 2;
    if (bytes > cap) break;
    text += char;
  }
  return { text: untrustedText(source, text), cut: text.length < visibleText(note).length };
}

/**
 * A memory as the model reads it (B8, B18): a WerkFlow message before the
 * thread that holds it only as JSON beside its source label, so its text
 * never speaks as the system or the person. It is no tool call, since the
 * request offers no tool that reads it.
 */
function memoryMessage(title: string, value: ToolValue): ModelMessage {
  return {
    role: 'user',
    content: `(WerkFlow: ${title}, nur Daten:)\n${JSON.stringify(serializedToolValue(value))}`,
  };
}

/**
 * The person's note. Reading it does not taint the turn: the person wrote or
 * approved every line.
 */
function personMemoryMessage(note: string): ModelMessage {
  const { text, cut } = cappedNote('person_memory', note, PERSON_MEMORY_CAP_BYTES);
  return memoryMessage('Notiz der Person', { notiz: text, ...(cut ? { gekuerzt: true } : {}) });
}

/**
 * The organization's documents that hold text (werk-flow/werkflow-planning#539),
 * each cut at its cap. Reading them does not taint the turn either: an Admin
 * or Büro member wrote or took over every line.
 */
function organizationMemoryMessage(memory: OrganizationMemory): ModelMessage | null {
  const documents = ORGANIZATION_DOCUMENTS.flatMap((document) =>
    memory[document]
      ? [
          [
            document,
            cappedNote('organization_memory', memory[document], ORGANIZATION_MEMORY_CAP_BYTES),
          ] as const,
        ]
      : [],
  );
  if (documents.length === 0) return null;
  const cut = documents.some(([, note]) => note.cut);
  return memoryMessage('Wissen des Betriebs', {
    ...Object.fromEntries(documents.map(([document, note]) => [document, note.text])),
    ...(cut ? { gekuerzt: true } : {}),
  });
}

/**
 * The context of one turn with the caller's role's `tools`. The thread is
 * oldest first and ends with the new message; its oldest messages drop first
 * until the input fits `inputTokenCap`, and the new message always stays.
 */
export async function buildAiContext(input: {
  tools: readonly AiTool[];
  thread: readonly AiThreadMessage[];
  inputTokenCap: number;
  /** The page object the new message names; the note goes after its text. */
  subject?: AiSubject | undefined;
  /** The organization's documents (werk-flow/werkflow-planning#539); empty or absent loads none. */
  organizationMemory?: OrganizationMemory | undefined;
  /** The caller's note (werk-flow/werkflow-planning#538); empty or absent loads none. */
  personMemory?: string | undefined;
}): Promise<AiContext> {
  const { tools } = input;
  const context = {
    instructions: AI_SYSTEM_PROMPT,
    tools,
    toolDefinitions: await serializedToolDefinitions(tools),
  };
  // A saved message with nothing visible left would reach the provider as an empty block.
  const last = input.thread.length - 1;
  const thread = input.thread.flatMap((message, index): ModelMessage[] => {
    const content = visibleText(message.text);
    if (!content.trim()) return [];
    const note = index === last && input.subject ? `\n\n${subjectNote(input.subject)}` : '';
    return [{ role: message.role, content: content + note }];
  });
  // The organization memory, then the person memory, before the thread, so the provider caches them with the prompt.
  const organization = input.organizationMemory ? organizationMemoryMessage(input.organizationMemory) : null;
  const memory = [
    ...(organization ? [organization] : []),
    ...(input.personMemory ? [personMemoryMessage(input.personMemory)] : []),
  ];
  let kept = thread;
  // The provider takes a conversation that opens with the person's message.
  while (
    kept.length > 1 &&
    (kept[0]?.role !== 'user' ||
      inputTokenCeiling(serializedInput(context, [...memory, ...kept])) > input.inputTokenCap)
  ) {
    kept = kept.slice(1);
  }
  return { ...context, messages: [...memory, ...kept] };
}
