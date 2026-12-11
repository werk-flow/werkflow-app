import 'server-only';

import { createHash } from 'node:crypto';

import type { AiModel } from '@/lib/ai/model';

// Thinking blocks in the replay provider (lib/ai/replay.ts) as Anthropic sends and checks them
// (werk-flow/werkflow-planning#927): each block is bound to the request that produced it, and a later
// request that sends one back changed, or after its tools or earlier messages changed, is refused.

/** A provider request and one part of its stream, as the replay model receives and sends them. */
export type StreamOptions = Parameters<AiModel['doStream']>[0];
export type StreamPart =
  Awaited<ReturnType<AiModel['doStream']>>['stream'] extends ReadableStream<infer Part> ? Part : never;

/** Marks a redacted thinking block in a transcript; the replay replaces it with data bound to its request. */
const REDACTED = 'replay-redacted';

/**
 * A thinking block as Anthropic streams it. Claude Haiku 5.5 omits the
 * thinking text by default, so a block without deltas is empty. The replay
 * adds the block's signature just before its end, as Anthropic's
 * `signature_delta` arrives (`signedThinking`).
 */
export function thinking(id: string, ...deltas: string[]): StreamPart[] {
  return [
    { type: 'reasoning-start', id },
    ...deltas.map((delta): StreamPart => ({ type: 'reasoning-delta', id, delta })),
    { type: 'reasoning-end', id },
  ];
}

/** A redacted thinking block: no text, only its opaque data. */
export function redactedThinking(id: string): StreamPart[] {
  return [
    { type: 'reasoning-start', id, providerMetadata: { anthropic: { redactedData: REDACTED } } },
    { type: 'reasoning-end', id },
  ];
}

/**
 * What a thinking block is bound to, as Anthropic binds it: the request's
 * tools, every message sent before the block's own, the block's kind and its
 * text (none for a redacted block). A request that changes any of them
 * invalidates the block.
 */
function thinkingBinding(
  tools: StreamOptions['tools'],
  before: StreamOptions['prompt'],
  kind: 'thinking' | 'redacted',
  text: string,
): string {
  return createHash('sha256')
    .update(JSON.stringify([tools ?? [], before, kind, text]))
    .digest('base64');
}

/**
 * The step's parts with each thinking block bound to this request: a
 * signature delta before the end of a thinking block, and the data of a
 * redacted one, as Anthropic sends them.
 */
export function signedThinking(parts: StreamPart[], options: StreamOptions): StreamPart[] {
  const bound = (kind: 'thinking' | 'redacted', text: string) =>
    thinkingBinding(options.tools, options.prompt, kind, text);
  const texts = new Map<string, string>();
  const redacted = new Set<string>();
  return parts.flatMap((part): StreamPart[] => {
    if (part.type === 'reasoning-start' && part.providerMetadata?.anthropic?.redactedData === REDACTED) {
      redacted.add(part.id);
      return [{ ...part, providerMetadata: { anthropic: { redactedData: bound('redacted', '') } } }];
    }
    if (part.type === 'reasoning-delta') texts.set(part.id, (texts.get(part.id) ?? '') + part.delta);
    if (part.type !== 'reasoning-end' || redacted.has(part.id)) return [part];
    const signature = bound('thinking', texts.get(part.id) ?? '');
    return [
      { type: 'reasoning-delta', id: part.id, delta: '', providerMetadata: { anthropic: { signature } } },
      part,
    ];
  });
}

const refusalBody = (message: string) =>
  JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message } });

/**
 * Anthropic's check of the thinking a request sends back: each block still
 * matches the tools, the messages before it and its own text. A block left
 * out passes; so does one without its signature or redacted data, which the
 * Anthropic adapter leaves out of the request. Returns the body of the
 * provider's 400 for a request it refuses, or null.
 */
export function refusedThinking(options: StreamOptions): string | null {
  for (const [index, message] of options.prompt.entries()) {
    if (message.role !== 'assistant') continue;
    for (const part of message.content) {
      if (part.type !== 'reasoning') continue;
      const anthropic = part.providerOptions?.anthropic;
      const signature = anthropic?.signature;
      const redacted = anthropic?.redactedData;
      const sent = typeof signature === 'string' ? signature : redacted;
      if (typeof sent !== 'string') continue;
      const before = options.prompt.slice(0, index);
      const expected =
        typeof signature === 'string'
          ? thinkingBinding(options.tools, before, 'thinking', part.text)
          : thinkingBinding(options.tools, before, 'redacted', '');
      if (sent !== expected) return refusalBody('Invalid `signature` in `thinking` block');
    }
  }
  return null;
}
