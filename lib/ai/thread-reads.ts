import 'server-only';

import type { ActionFailure } from '@/lib/action-result';
import type { AiTurnFailure } from '@/lib/ai/turn';
import { AI_TURN_FAILURE_MESSAGES } from '@/lib/ai/turn-messages';
import { logError } from '@/lib/logging';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { matchedPreview, threadPreview } from '@/lib/ai/thread-preview';
import { rowFromItem } from '@/lib/ai/thread-rows';
import {
  type AiThreadEntry,
  type AiThreadHeading,
  type AiThreadSummary,
  type AiThreadWindow,
  UNTITLED_THREAD,
  aiThreadPageInput,
  aiThreadWindowInput,
  aiToolDetailInput,
} from '@/lib/ai/thread-types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { z } from '@/lib/zod';

// The chat page's reads of the caller's own WerkFlow KI threads
// (werk-flow/werkflow-planning#530). They run as the signed-in user, so RLS
// lets only the author read a thread, and they filter by the caller's
// organization as well.

/** Threads per page of the list, latest activity first. */
const THREAD_PAGE_SIZE = 30;
/** Entries a thread opens with, newest first (brief non-negotiable 5): messages and the rows between them. */
const WINDOW_MESSAGES = 40;
/** UTF-8 bytes of message text and row bodies a window carries at most; older entries page in. */
const WINDOW_BYTES = 256_000;

const bodySchema = z.object({ text: z.string(), failure: z.string().optional() });
const fileBodySchema = z.object({
  fileId: z.string(),
  name: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number(),
  pages: z.number().nullable(),
  origin: z.enum(['upload', 'agent']),
});

function isTurnFailure(code: string): code is AiTurnFailure {
  return Object.hasOwn(AI_TURN_FAILURE_MESSAGES, code);
}

function turnFailureSentence(code: string | undefined): string | null {
  if (code === undefined) return null;
  return AI_TURN_FAILURE_MESSAGES[isTurnFailure(code) ? code : 'interrupted'];
}

/**
 * A character the chat list's line keeps (`threadPreview`): neither white space nor a Markdown mark it strips.
 * Read alike by Postgres `~` and the in-memory admin's JavaScript.
 */
const KEPT_BY_THE_LINE = '[^\\s*_~`#>]';

/**
 * A page of the caller's threads in the organization, with whether more follow. The first page also counts
 * every thread of theirs (`total`, „Alle N“ on the phone's start); a later page counts none.
 */
export async function getAiThreadPage(
  input: z.infer<typeof aiThreadPageInput>,
): Promise<
  { success: true; threads: AiThreadSummary[]; hasMore: boolean; total: number | null } | ActionFailure
> {
  const parsed = aiThreadPageInput.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveActionContextFor(parsed.data.organizationId);
  if (!auth.success) return auth;
  const { orgId, userId } = auth.context;
  const supabase = await createSupabaseServerClient();
  // Each thread with its last message that keeps a character on the line: white space or Markdown marks alone
  // (`** **`) never empty it, and an emoji answer still shows. A failed answer without text shows the one before.
  const before = parsed.data.before;
  let query = supabase
    .from('ai_threads')
    .select('id, title, created_at, updated_at, ai_thread_items(body)', before ? {} : { count: 'exact' })
    .eq('organization_id', orgId)
    .eq('user_id', userId)
    .in('ai_thread_items.kind', ['user_message', 'assistant_message'])
    .filter('ai_thread_items.body->>text', 'match', KEPT_BY_THE_LINE)
    .order('sequence', { referencedTable: 'ai_thread_items', ascending: false })
    .limit(1, { referencedTable: 'ai_thread_items' });
  if (before)
    query = query.or(
      `updated_at.lt.${before.updatedAt},and(updated_at.eq.${before.updatedAt},id.gt.${before.id})`,
    );
  const [{ data, error, count }, waiting] = await Promise.all([
    query
      .order('updated_at', { ascending: false })
      .order('id')
      .limit(THREAD_PAGE_SIZE + 1),
    readCompleteRows(
      (from, to) => pendingApprovalsOf(auth.context).order('id').range(from, to),
      LIST_ROW_CAP,
    ),
  ]);
  if (error) {
    logError('getAiThreadPage: thread read failed', error);
    return { success: false, error: 'load_failed' };
  }
  if (waiting.error) {
    logError('getAiThreadPage: waiting card read failed', waiting.error);
    return { success: false, error: 'load_failed' };
  }
  const waitingChanges = Map.groupBy(waiting.data, (approval) => approval.thread_id);
  return {
    success: true,
    threads: data.slice(0, THREAD_PAGE_SIZE).map((thread) => {
      const body = bodySchema.safeParse(thread.ai_thread_items[0]?.body);
      return {
        id: thread.id,
        title: thread.title,
        createdAt: thread.created_at,
        updatedAt: thread.updated_at,
        preview: body.success ? threadPreview(body.data.text) : null,
        waiting: (waitingChanges.get(thread.id) ?? []).map((approval) => ({
          key: approval.item_key,
          expiresAt: approval.expires_at,
        })),
      };
    }),
    hasMore: data.length > THREAD_PAGE_SIZE,
    total: before ? null : count,
  };
}

/** A chat of the caller that holds a query, and the line of its latest message that holds it, if one does. */
export type AiThreadSearchHit = { id: string; title: string; line: string | null };

const MESSAGE_KINDS = ['user_message', 'assistant_message'] as const;

/**
 * The caller's chats in the organization whose title or message text holds the query (`ilike`), latest
 * activity first: the first `limit` of them, and how many hold it. Null when a read failed. Like the list,
 * it runs as the signed-in user, so RLS lets only the author's threads through, and it filters by the
 * caller and the organization as well.
 */
export async function searchAiThreads(
  caller: { orgId: string; userId: string },
  query: string,
  limit: number,
): Promise<{ hits: AiThreadSearchHit[]; total: number } | null> {
  const supabase = await createSupabaseServerClient();
  const pattern = `%${query}%`;
  const [byTitle, byText] = await Promise.all([
    readCompleteRows(
      (from, to) =>
        supabase
          .from('ai_threads')
          .select('id, updated_at')
          .eq('organization_id', caller.orgId)
          .eq('user_id', caller.userId)
          .ilike('title', pattern)
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
    readCompleteRows(
      (from, to) =>
        supabase
          .from('ai_threads')
          .select('id, updated_at, ai_thread_items!inner(sequence)')
          .eq('organization_id', caller.orgId)
          .eq('user_id', caller.userId)
          .in('ai_thread_items.kind', MESSAGE_KINDS)
          .filter('ai_thread_items.body->>text', 'ilike', pattern)
          .limit(1, { referencedTable: 'ai_thread_items' })
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  ]);
  const failed = byTitle.error ?? byText.error;
  if (failed) {
    logError('searchAiThreads: match read failed', failed);
    return null;
  }
  const matched = new Map([...byTitle.data, ...byText.data].map((thread) => [thread.id, thread.updated_at]));
  const first = [...matched]
    .toSorted(
      ([leftId, left], [rightId, right]) => right.localeCompare(left) || leftId.localeCompare(rightId),
    )
    .slice(0, limit)
    .map(([id]) => id);
  if (first.length === 0) return { hits: [], total: 0 };
  const { data, error } = await readInBatches(first, (batch) =>
    supabase
      .from('ai_threads')
      .select('id, title, ai_thread_items(body)')
      .eq('organization_id', caller.orgId)
      .eq('user_id', caller.userId)
      .in('id', batch)
      .in('ai_thread_items.kind', MESSAGE_KINDS)
      .filter('ai_thread_items.body->>text', 'ilike', pattern)
      .order('sequence', { referencedTable: 'ai_thread_items', ascending: false })
      .limit(1, { referencedTable: 'ai_thread_items' }),
  );
  if (error) {
    logError('searchAiThreads: hit read failed', error);
    return null;
  }
  const threads = new Map(data.map((thread) => [thread.id, thread]));
  const hits = first.flatMap((id) => {
    const thread = threads.get(id);
    if (!thread) return [];
    const body = bodySchema.safeParse(thread.ai_thread_items[0]?.body);
    const line = body.success ? matchedPreview(body.data.text, query) : null;
    return [{ id, title: thread.title ?? UNTITLED_THREAD, line }];
  });
  return { hits, total: matched.size };
}

/**
 * The caller's changes that still wait for them: pending and not expired.
 * Approvals are server-only: the author's own, read by the service.
 */
function pendingApprovalsOf(caller: { orgId: string; userId: string }) {
  return createSupabaseAdminClient()
    .from('ai_approvals')
    .select('thread_id, item_key, expires_at')
    .eq('organization_id', caller.orgId)
    .eq('user_id', caller.userId)
    .eq('status', 'pending')
    .gt('expires_at', new Date().toISOString());
}

/**
 * The caller's thread as it opens: its latest messages under a byte cap, or
 * the ones before `beforeSequence` when older history pages in. A catch-up
 * from the live channel's cursor reads the messages from `afterSequence` on,
 * oldest first; when more follow than one window holds, it reads the latest
 * window instead, which says that older messages exist, reaching back to the
 * cursor. A thread opens reaching back to the turn of a card that still waits
 * for the caller. A thread that is not the caller's reads as not found.
 */
export async function getAiThreadWindow(
  input: z.infer<typeof aiThreadWindowInput>,
): Promise<{ success: true; window: AiThreadWindow } | ActionFailure> {
  const read = await getAiThreadOpening(input);
  return read.success ? { success: true, window: read.window } : read;
}

/**
 * The thread's window with its heading, for the page that opens it by its
 * address: the list may not have read it. A tab's reads take the window alone,
 * so a live catch-up stays small (lib/ai/live/transfer-budget.test.ts).
 */
export async function getAiThreadOpening(
  input: z.infer<typeof aiThreadWindowInput>,
): Promise<{ success: true; window: AiThreadWindow; thread: AiThreadHeading } | ActionFailure> {
  const parsed = aiThreadWindowInput.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveActionContextFor(parsed.data.organizationId);
  if (!auth.success) return auth;
  const { orgId } = auth.context;
  const supabase = await createSupabaseServerClient();
  const thread = await readOwnThread(supabase, auth.context, parsed.data.threadId);
  if (typeof thread === 'string') return { success: false, error: thread };
  const { afterSequence, beforeSequence } = parsed.data;
  const items = (bound: { after?: number; before?: number }) =>
    readWindowItems(supabase, orgId, parsed.data.threadId, bound);
  if (afterSequence !== undefined) {
    const newer = await items({ after: afterSequence });
    if (newer === 'load_failed') return { success: false, error: 'load_failed' };
    if (!newer.window.hasOlder) return { success: true, window: newer.window, thread };
  }
  const latest = await items(beforeSequence === undefined ? {} : { before: beforeSequence });
  if (latest === 'load_failed') return { success: false, error: 'load_failed' };
  const { window } = latest;
  if (beforeSequence !== undefined || !window.hasOlder) return { success: true, window, thread };
  // A catch-up reaches back to its cursor, so a card decided meanwhile shows decided; an open reaches
  // back to the turn of the oldest card still waiting whose reach fits.
  const starts =
    afterSequence === undefined
      ? await readWaitingTurnStarts(supabase, auth.context, parsed.data.threadId)
      : [afterSequence];
  if (starts === 'load_failed') return { success: false, error: 'load_failed' };
  const back = await readBackTo(supabase, orgId, parsed.data.threadId, starts, latest);
  if (back === 'load_failed') return { success: false, error: 'load_failed' };
  return { success: true, window: { ...window, messages: [...back, ...window.messages] }, thread };
}

/** Entries a window reaches back at most, for a catch-up's cursor or a waiting card below it. */
const REACH_BACK = 200;
/** Waiting changes of one thread the reach considers, the newest: the nearer a turn, the likelier it fits. */
const WAITING_CHANGES = 50;

/**
 * Where the turns of the cards still waiting for the caller start, oldest
 * first: each turn's question, else its answer, else its first card row.
 */
async function readWaitingTurnStarts(
  supabase: ThreadClient,
  caller: { orgId: string; userId: string },
  threadId: string,
): Promise<number[] | 'load_failed'> {
  const waiting = await pendingApprovalsOf(caller)
    .eq('thread_id', threadId)
    .order('created_at', { ascending: false })
    .limit(WAITING_CHANGES);
  if (waiting.error) {
    logError('getAiThreadWindow: waiting card read failed', waiting.error);
    return 'load_failed';
  }
  if (waiting.data.length === 0) return [];
  const commandOf = (key: string) => key.split(':')[0] ?? key;
  const commands = new Set(waiting.data.map((approval) => commandOf(approval.item_key)));
  const keys = [
    ...waiting.data.map((approval) => approval.item_key),
    ...[...commands].flatMap((command) => [`${command}:user`, `${command}:assistant`]),
  ];
  const items = await supabase
    .from('ai_thread_items')
    .select('idempotency_key, sequence')
    .eq('organization_id', caller.orgId)
    .eq('thread_id', threadId)
    .in('idempotency_key', keys)
    .limit(keys.length);
  if (items.error) {
    logError('getAiThreadWindow: waiting card read failed', items.error);
    return 'load_failed';
  }
  const starts = new Map<string, number>();
  for (const item of items.data) {
    const command = commandOf(item.idempotency_key);
    starts.set(command, Math.min(starts.get(command) ?? item.sequence, item.sequence));
  }
  return [...starts.values()].toSorted((left, right) => left - right);
}

const spanSchema = z.object({ rows: z.number(), bytes: z.number() });

/**
 * The entries from the first start whose reach fits up to the window, so the
 * window stays connected and paging and the live cursor go on from it. Each
 * reach is measured in the database first (measure_ai_thread_span): past
 * REACH_BACK entries or the window's byte cap with the window, it tries the
 * next start; when none fits, the window stays as it is.
 */
async function readBackTo(
  supabase: ThreadClient,
  organizationId: string,
  threadId: string,
  starts: readonly number[],
  latest: { window: AiThreadWindow; bytes: number },
): Promise<AiThreadEntry[] | 'load_failed'> {
  const oldest = latest.window.messages[0]?.sequence;
  for (const from of starts) {
    if (oldest === undefined || from >= oldest) return [];
    // The service measures: the caller's own thread, which getAiThreadWindow read as theirs.
    const measured = await createSupabaseAdminClient().rpc('measure_ai_thread_span', {
      p_organization_id: organizationId,
      p_thread_id: threadId,
      p_from: from,
      p_before: oldest,
      p_max_rows: REACH_BACK,
    });
    const span = spanSchema.safeParse(measured.data);
    if (measured.error || !span.success) {
      logError('getAiThreadWindow: reach-back measure failed', measured.error ?? 'invalid_result');
      return 'load_failed';
    }
    if (span.data.rows > REACH_BACK || span.data.bytes + latest.bytes > WINDOW_BYTES) continue;
    const gap = await supabase
      .from('ai_thread_items')
      .select('idempotency_key, sequence, kind, status, body, created_at')
      .eq('organization_id', organizationId)
      .eq('thread_id', threadId)
      .gte('sequence', from)
      .lt('sequence', oldest)
      .order('sequence')
      .limit(REACH_BACK);
    if (gap.error) {
      logError('getAiThreadWindow: reach-back read failed', gap.error);
      return 'load_failed';
    }
    // A row may have grown since the measure, such as an answer still being written: the cap holds,
    // and the next start's reach is shorter.
    const shown = gap.data.flatMap((item) => messageFromItem(item) ?? []);
    const bytes = shown.reduce((sum, entry) => sum + entry.bytes, latest.bytes);
    if (bytes <= WINDOW_BYTES) return shown.map((entry) => entry.entry);
  }
  return [];
}

type ThreadClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

/** Whether the thread is the caller's in their organization: another person's reads as not found. */
async function readOwnThread(
  supabase: ThreadClient,
  caller: { orgId: string; userId: string },
  threadId: string,
): Promise<AiThreadHeading | 'not_found' | 'load_failed'> {
  const { data, error } = await supabase
    .from('ai_threads')
    .select('id, title, created_at')
    .eq('organization_id', caller.orgId)
    .eq('user_id', caller.userId)
    .eq('id', threadId)
    .maybeSingle();
  if (error) {
    logError('aiThreadReads: thread read failed', error);
    return 'load_failed';
  }
  return data ? { id: data.id, title: data.title, createdAt: data.created_at } : 'not_found';
}

const toolDetailSchema = z.object({
  input: z.json().optional(),
  result: z.json().optional(),
  resultOmitted: z.literal(true).optional(),
});

/** What an opened tool row shows: the call's input and result as the model read them. */
type AiToolDetail = z.infer<typeof toolDetailSchema>;

/**
 * One tool row's detail, read only when the person opens the row (brief
 * non-negotiable 5): the input the tool ran with and the result it gave. A
 * row that is not in the caller's own thread reads as not found.
 */
export async function getAiToolDetail(
  input: z.infer<typeof aiToolDetailInput>,
): Promise<{ success: true; detail: AiToolDetail } | ActionFailure> {
  const parsed = aiToolDetailInput.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveActionContextFor(parsed.data.organizationId);
  if (!auth.success) return auth;
  const supabase = await createSupabaseServerClient();
  const thread = await readOwnThread(supabase, auth.context, parsed.data.threadId);
  if (typeof thread === 'string') return { success: false, error: thread };
  const { data, error } = await supabase
    .from('ai_thread_items')
    .select('detail')
    .eq('organization_id', auth.context.orgId)
    .eq('thread_id', parsed.data.threadId)
    .eq('idempotency_key', parsed.data.key)
    .eq('kind', 'tool_call')
    .maybeSingle();
  if (error) {
    logError('getAiToolDetail: detail read failed', error);
    return { success: false, error: 'load_failed' };
  }
  if (!data) return { success: false, error: 'not_found' };
  const detail = toolDetailSchema.safeParse(data.detail ?? {});
  return { success: true, detail: detail.success ? detail.data : {} };
}

/** A stored message as the timeline shows it, with the bytes it counts against the window. */
function messageFromItem(item: {
  idempotency_key: string;
  sequence: number;
  kind: string;
  status: AiThreadEntry['status'];
  body: unknown;
  created_at: string;
}): { entry: AiThreadEntry; bytes: number } | null {
  const base = { key: item.idempotency_key, sequence: item.sequence, status: item.status };
  const message = { ...base, at: item.created_at };
  if (item.kind === 'file') {
    // Only the file's name and size come with the thread; its bytes load when it is opened.
    const file = fileBodySchema.safeParse(item.body);
    return file.success
      ? { entry: { ...message, role: 'file', text: '', failure: null, file: file.data }, bytes: 0 }
      : null;
  }
  if (item.kind !== 'user_message' && item.kind !== 'assistant_message') {
    const row = rowFromItem(item);
    return row ? { entry: row, bytes: Buffer.byteLength(JSON.stringify(item.body), 'utf8') } : null;
  }
  const body = bodySchema.safeParse(item.body);
  const text = body.success ? body.data.text : '';
  return {
    bytes: Buffer.byteLength(text, 'utf8'),
    entry: {
      ...message,
      role: item.kind === 'user_message' ? 'user' : 'assistant',
      text,
      failure:
        item.status === 'complete' ? null : turnFailureSentence(body.success ? body.data.failure : undefined),
    },
  };
}

/**
 * Up to a window of entries of every kind, in sequence order, so the window
 * has no hole a row would leave. With `after`, the ones from that sequence
 * on; `hasOlder` then says that they did not fit. Otherwise the latest ones,
 * or those before `before`, newest first under the byte cap. A row of a kind
 * this build cannot show takes its place unshown.
 */
async function readWindowItems(
  supabase: ThreadClient,
  organizationId: string,
  threadId: string,
  bound: { after?: number; before?: number },
): Promise<{ window: AiThreadWindow; bytes: number } | 'load_failed'> {
  let query = supabase
    .from('ai_thread_items')
    .select('idempotency_key, sequence, kind, status, body, created_at')
    .eq('organization_id', organizationId)
    .eq('thread_id', threadId);
  if (bound.before !== undefined) query = query.lt('sequence', bound.before);
  if (bound.after !== undefined) query = query.gte('sequence', bound.after);
  const { data, error } = await query
    .order('sequence', { ascending: bound.after !== undefined })
    .limit(WINDOW_MESSAGES + 1);
  if (error) {
    logError('getAiThreadWindow: item read failed', error);
    return 'load_failed';
  }
  const messages: AiThreadEntry[] = [];
  let bytes = 0;
  let read = 0;
  for (const item of data.slice(0, WINDOW_MESSAGES)) {
    const shown = messageFromItem(item);
    if (read > 0 && bytes + (shown?.bytes ?? 0) > WINDOW_BYTES) break;
    bytes += shown?.bytes ?? 0;
    read += 1;
    if (shown) messages.push(shown.entry);
  }
  const hasOlder = read < data.length;
  return {
    window: { messages: bound.after === undefined ? messages.reverse() : messages, hasOlder },
    bytes,
  };
}

/**
 * When a started turn's items were saved, by id: the times its messages show. Null when the read failed:
 * the messages then show no time until the thread is read again, and the turn runs on.
 */
export async function readSavedTimes(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  organizationId: string,
  ids: readonly string[],
): Promise<ReadonlyMap<string, string> | null> {
  const { data, error } = await readInBatches(ids, (batch) =>
    admin
      .from('ai_thread_items')
      .select('id, created_at')
      .eq('organization_id', organizationId)
      .in('id', [...batch]),
  );
  if (error) {
    logError('startAiTurn: saved time read failed', error);
    return null;
  }
  return new Map(data.map((item) => [item.id, item.created_at]));
}
