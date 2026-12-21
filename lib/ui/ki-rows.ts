import type {
  AiApprovalCard,
  AiApprovalState,
  AiPageLink,
  AiThreadEntry,
  AiThreadRow,
  AiToolRow,
  AiWaitingChange,
} from '@/lib/ai/thread-types';
import { threadPreview } from '@/lib/ai/thread-preview';
import { AI_TURN_FAILURE_MESSAGES } from '@/lib/ai/turn-messages';
import { sameOriginTarget } from '@/lib/ui/ai-markdown-text';

// What the WerkFlow KI timeline derives from its entries (werk-flow/werkflow-planning#533):
// where a row stands, whether a question is answered, and what an opened tool
// row lists. The rows themselves render in components/ki/ki-rows.tsx.

/** The command a stored entry belongs to: every key of a turn starts with its command id. */
export const commandOf = (key: string): string => key.split(':')[0] ?? key;

/** The failures that a second try of the same question may get past: the rest would end the same way. */
const RESENDABLE = new Set<string>(
  (['undecidable', 'timeout', 'provider_unavailable', 'interrupted'] as const).map(
    (failure) => AI_TURN_FAILURE_MESSAGES[failure],
  ),
);

/**
 * A sent turn before the server gives it its sequences: after the newest saved row, where they will place
 * it. At sequence 0 it would stand above a long chat's history, outside the rows the timeline renders.
 */
export function afterSaved<Entry extends { sequence: number }>(
  saved: readonly { sequence: number }[],
  sent: readonly Entry[],
): Entry[] {
  const last = saved.reduce((newest, entry) => Math.max(newest, entry.sequence), 0);
  return sent.map((entry, index) => ({ ...entry, sequence: last + 1 + index }));
}

/**
 * Whether a turn made, or may have made, something that stays: a draft, a change that ran, or a file of
 * WerkFlow KI. A draft call without its result may have saved its draft, so it counts.
 */
function turnMadeSomething(entries: readonly AiThreadEntry[], key: string): boolean {
  const command = commandOf(key);
  return entries.some(
    (entry) =>
      commandOf(entry.key) === command &&
      ((entry.role === 'tool' &&
        ((entry.control === 'draft' && (entry.outcome === 'ok' || entry.outcome === null)) ||
          entry.approval?.state === 'executed')) ||
        (entry.role === 'file' && entry.file.origin === 'agent')),
  );
}

/** What a failed answer means for its question: its failure, then whether its turn left something behind. */
export function failureExplanation(
  entries: readonly AiThreadEntry[],
  answer: { key: string; failure: string },
): string {
  return `${answer.failure} ${
    turnMadeSomething(entries, answer.key)
      ? 'Deine Frage ist gespeichert. Was schon angelegt wurde, siehst du oben.'
      : 'Deine Frage ist gespeichert, und es wurde nichts angelegt.'
  }`;
}

/** The turn's running tool, which its running answer names on its own line. */
function runningTool<Entry extends AiThreadEntry>(turn: readonly Entry[]): Entry | undefined {
  return turn.findLast((entry) => entry.role === 'tool' && entry.status === 'streaming');
}

/** What a running answer does now: its turn's running tool, else the first open step of its plan; null while it only writes. */
export function runningStep(entries: readonly AiThreadEntry[], answerKey: string): string | null {
  const turn = entries.filter((entry) => commandOf(entry.key) === commandOf(answerKey));
  const tool = runningTool(turn);
  if (tool?.role === 'tool') return tool.doing ?? tool.label;
  const plan = turn.findLast((entry) => entry.role === 'todo');
  return plan?.role === 'todo' ? (plan.steps.find((step) => !step.done)?.text ?? null) : null;
}

/** The final turn's whole answer with text, which „Kopieren“ copies; none while an answer runs. */
export function finalWholeAnswer(entries: readonly AiThreadEntry[]): { key: string; text: string } | null {
  if (!entries.length || entries.some((entry) => entry.role === 'assistant' && entry.status === 'streaming'))
    return null;
  const last = entries.reduce((a, b) => (a.sequence > b.sequence ? a : b));
  const answer = entries.find(
    (entry) => entry.role === 'assistant' && commandOf(entry.key) === commandOf(last.key),
  );
  return answer?.role === 'assistant' &&
    answer.status === 'complete' &&
    answer.failure === null &&
    answer.text.trim()
    ? { key: answer.key, text: answer.text }
    : null;
}

/**
 * The final turn's question, when its answer `ended` as asked and asking it again cannot make anything twice:
 * the turn made nothing, and no answer runs. A cropped turn may have files outside this window.
 */
function finalQuestion(
  entries: readonly AiThreadEntry[],
  hasOlder: boolean,
  ended: (failure: string | null) => boolean,
): { key: string; text: string } | null {
  if (!entries.length) return null;
  // An earlier turn can settle after a newer one arrived from another tab.
  const last = entries.reduce((a, b) => (a.sequence > b.sequence ? a : b));
  const command = commandOf(last.key);
  const turn = entries.filter((entry) => commandOf(entry.key) === command);
  const answer = turn.find((entry) => entry.role === 'assistant');
  const question = turn.find((entry) => entry.role === 'user');
  if (
    answer?.role !== 'assistant' ||
    answer.status === 'streaming' ||
    !ended(answer.failure) ||
    turnMadeSomething(turn, answer.key) ||
    question?.role !== 'user' ||
    !question.text.trim() ||
    (hasOlder && !entries.some((entry) => entry.sequence < question.sequence)) ||
    turn.some((entry) => entry.role === 'file') ||
    entries.some((entry) => entry.role === 'assistant' && entry.status === 'streaming')
  )
    return null;
  return { key: answer.key, text: question.text };
}

/** The question „Erneut senden“ sends again: a failed final turn's, whose failure a second try may get past. */
export function resendableQuestion(
  entries: readonly AiThreadEntry[],
  hasOlder: boolean,
): { key: string; text: string } | null {
  return finalQuestion(entries, hasOlder, (failure) => failure !== null && RESENDABLE.has(failure));
}

/**
 * The question „Neu antworten“ asks again under a whole final answer: sent as a new message, its answer
 * stands below, and it declines a Vorschlag that still waits (werk-flow/werkflow-planning#1042, rows 9 and 6).
 */
export function answerAgainQuestion(
  entries: readonly AiThreadEntry[],
  hasOlder: boolean,
): { key: string; text: string } | null {
  return finalQuestion(entries, hasOlder, (failure) => failure === null);
}

/**
 * The timeline's order. A turn's tool calls and to-do list stand above its
 * answer, where the work happened before the answer was written; the changes
 * it proposed stand below it, as what the answer asks the person to confirm;
 * everything else, a question included, stands at its sequence.
 */
function timelineOrder<Entry extends AiThreadEntry>(entries: readonly Entry[]): Entry[] {
  const answers = new Map(
    entries.flatMap((entry) =>
      entry.role === 'assistant' ? [[commandOf(entry.key), entry.sequence] as const] : [],
    ),
  );
  const place = (entry: Entry): [number, number, number] => {
    const answer = answers.get(commandOf(entry.key));
    if (answer === undefined || (entry.role !== 'tool' && entry.role !== 'todo'))
      return [entry.sequence, 1, 0];
    return [answer, entry.role === 'tool' && entry.approval ? 2 : 0, entry.sequence];
  };
  return entries.toSorted((left, right) => {
    const [a, b] = [place(left), place(right)];
    return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  });
}

/** The changes one turn proposed, on one card: the timeline shows them as one entry. */
export type AiCardEntry = { role: 'card'; key: string; sequence: number; turn: string; rows: AiToolRow[] };

/** Two or more reads of one turn, on one card („3 Prüfungen“) where the first stands. */
export type AiChecksEntry = { role: 'checks'; key: string; sequence: number; rows: AiToolRow[] };

/** The pages a turn's reads read, after everything of the turn („Quellen“). */
export type AiSourcesEntry = { role: 'sources'; key: string; sequence: number; sources: AiPageLink[] };

const isRead = (entry: AiThreadEntry): entry is AiToolRow =>
  entry.role === 'tool' && entry.control === 'read' && !entry.approval;

const isProposed = (entry: AiThreadEntry): entry is AiToolRow =>
  entry.role === 'tool' && entry.approval !== null;

/** Each turn's sources, once per page, in the order its reads ran. */
function turnSources(entries: readonly AiThreadEntry[]): Map<string, AiPageLink[]> {
  const sources = new Map<string, AiPageLink[]>();
  for (const entry of entries) {
    if (entry.role !== 'tool' || !entry.source) continue;
    const turn = sources.get(commandOf(entry.key)) ?? [];
    if (!turn.some((source) => source.href === entry.source?.href)) turn.push(entry.source);
    sources.set(commandOf(entry.key), turn);
  }
  return sources;
}

/**
 * The tools a running answer names on its own line (runningStep), as the ki-chat mockup draws a running
 * answer: one line with its Stopp. Each shows as its row once it is done.
 */
function namedByTheirAnswer(entries: readonly AiThreadEntry[]): Set<string> {
  const named = new Set<string>();
  for (const answer of entries) {
    if (answer.role !== 'assistant' || answer.status !== 'streaming') continue;
    const tool = runningTool(entries.filter((entry) => commandOf(entry.key) === commandOf(answer.key)));
    if (tool) named.add(tool.key);
  }
  return named;
}

/**
 * The timeline's entries in its order: each turn's proposed changes gathered on one card where the first
 * stands, two or more of its reads on one card of checks, and the pages its reads read after the turn. A
 * tool its running answer names on its line waits there until it is done.
 */
export function timelineEntries<Entry extends AiThreadEntry>(
  entries: readonly Entry[],
): (Entry | AiCardEntry | AiChecksEntry | AiSourcesEntry)[] {
  const named = namedByTheirAnswer(entries);
  const ordered = timelineOrder(entries).filter((entry) => !named.has(entry.key));
  const reads = new Map<string, number>();
  for (const entry of ordered.filter(isRead))
    reads.set(commandOf(entry.key), (reads.get(commandOf(entry.key)) ?? 0) + 1);
  const sources = turnSources(ordered);
  const cards = new Map<string, AiCardEntry | AiChecksEntry>();
  /** Adds a row to its turn's card, or starts the card where the row stands. */
  const gathered = (row: AiToolRow, key: string, start: () => AiCardEntry | AiChecksEntry) => {
    const card = cards.get(key);
    if (card) {
      card.rows.push(row);
      return [];
    }
    const created = start();
    cards.set(key, created);
    return [created];
  };
  return ordered.flatMap((entry, index): (Entry | AiCardEntry | AiChecksEntry | AiSourcesEntry)[] => {
    const turn = commandOf(entry.key);
    const next = ordered[index + 1];
    // The turn's sources follow its last entry.
    const read = next && commandOf(next.key) === turn ? [] : (sources.get(turn) ?? []);
    const after: AiSourcesEntry[] = read.length
      ? [{ role: 'sources', key: `${turn}:sources`, sequence: entry.sequence, sources: read }]
      : [];
    if (isProposed(entry)) {
      const row = entry;
      return [
        ...gathered(row, `${turn}:card`, () => ({
          role: 'card',
          key: `${turn}:card`,
          sequence: row.sequence,
          turn,
          rows: [row],
        })),
        ...after,
      ];
    }
    if (isRead(entry) && (reads.get(turn) ?? 0) > 1) {
      const row = entry;
      return [
        ...gathered(row, `${turn}:checks`, () => ({
          role: 'checks',
          key: `${turn}:checks`,
          sequence: row.sequence,
          rows: [row],
        })),
        ...after,
      ];
    }
    return [entry, ...after];
  });
}

const turnAnswerOf = (entries: readonly AiThreadEntry[], key: string): AiThreadEntry | undefined =>
  entries.find((entry) => entry.role === 'assistant' && commandOf(entry.key) === commandOf(key));

/**
 * What a question's row shows: the person's answer is their next message, so
 * a question with a message after it that got its own turn is answered with
 * that text. A reply refused before its turn started (another answer was
 * still being written) leaves the question open, and tapping again sends the
 * same command. Only the thread's last question without an answer waits for
 * one, and only once the turn that asked has ended, on every tab.
 */
export function questionAnswer(
  entries: readonly AiThreadEntry[],
  question: AiThreadRow,
): { answered: string } | 'open' | 'closed' {
  // The page can hold a later turn before an earlier one settled, so the first reply goes by sequence.
  const after = entries
    .filter((entry) => entry.sequence > question.sequence)
    .toSorted((left, right) => left.sequence - right.sequence);
  // A reply answers only the latest question before it.
  const next = after.find((entry) => entry.role === 'question')?.sequence ?? Number.POSITIVE_INFINITY;
  const reply = after.find(
    (entry) => entry.role === 'user' && entry.sequence < next && turnAnswerOf(entries, entry.key),
  );
  if (reply?.role === 'user') return { answered: reply.text };
  // An answer on an older page than the question has ended: only the latest turn can still run.
  const asking = turnAnswerOf(entries, question.key);
  const settled = asking === undefined || asking.status !== 'streaming';
  return settled && !after.some((entry) => entry.role === 'question') ? 'open' : 'closed';
}

/**
 * Whether a row still runs: one left running by a turn that ended (its
 * answer finished) shows as broken off.
 */
export function rowRunning(entries: readonly AiThreadEntry[], row: AiThreadRow): boolean | 'stopped' {
  if (row.status !== 'streaming') return false;
  const answer = entries.find(
    (entry) => entry.role === 'assistant' && commandOf(entry.key) === commandOf(row.key),
  );
  return answer && answer.status !== 'streaming' ? 'stopped' : true;
}

/** Where a card's change stands as shown at `now`: one left pending past its expiry can no longer run. */
export function approvalShownState(approval: AiApprovalCard, now: number): AiApprovalState {
  return approval.state === 'pending' && Date.parse(approval.expiresAt) <= now ? 'expired' : approval.state;
}

/**
 * The card that waits for the person: the changes of the latest settled turn
 * that still wait and have not expired, by that turn. Related changes of one
 * turn share it (B7); a turn whose answer is still written may add more, so
 * its card waits until it ends. An older turn's card waits until this one is
 * decided.
 */
export function waitingApprovals(
  entries: readonly AiThreadEntry[],
  now: number,
): { turn: string; rows: AiToolRow[] } | null {
  const writing = new Set(
    entries.flatMap((entry) =>
      entry.role === 'assistant' && entry.status === 'streaming' ? [commandOf(entry.key)] : [],
    ),
  );
  const waiting = entries
    .filter(
      (entry): entry is AiToolRow =>
        entry.role === 'tool' &&
        entry.approval !== null &&
        approvalShownState(entry.approval, now) === 'pending' &&
        !writing.has(commandOf(entry.key)),
    )
    .toSorted((left, right) => left.sequence - right.sequence);
  const latest = waiting.at(-1);
  if (!latest) return null;
  const turn = commandOf(latest.key);
  return { turn, rows: waiting.filter((row) => commandOf(row.key) === turn) };
}

/**
 * A thread's line and waiting changes in the chat list, from the rows the page last read of it, which are
 * newer than the list's read: the newest message with words, null when the rows hold none, and the changes
 * that wait at `now`. The rows judge only the changes they hold; one the list found beyond them waits until
 * it expires.
 */
export function threadListState(
  entries: readonly AiThreadEntry[],
  listed: readonly AiWaitingChange[],
  now: number,
): { preview: string | null; waiting: AiWaitingChange[] } {
  let preview: string | null = null;
  // Newest first, and only until one has words: a window may hold many long messages.
  for (const entry of entries.toSorted((left, right) => right.sequence - left.sequence)) {
    preview = entry.role === 'user' || entry.role === 'assistant' ? threadPreview(entry.text) : null;
    if (preview !== null) break;
  }
  const held = new Set(entries.map((entry) => entry.key));
  const shown = (waitingApprovals(entries, now)?.rows ?? []).flatMap((row) =>
    row.approval ? [{ key: row.key, expiresAt: row.approval.expiresAt }] : [],
  );
  const beyond = listed.filter((change) => !held.has(change.key) && Date.parse(change.expiresAt) > now);
  return { preview, waiting: [...shown, ...beyond] };
}

type Json = string | number | boolean | null | Json[] | { [key: string]: Json | undefined };

/** A tool result's text: plain, or record text with its source label. */
function resultText(value: Json | undefined): string | null {
  if (typeof value === 'string') return value || null;
  if (typeof value === 'number') return String(value);
  if (value && typeof value === 'object' && !Array.isArray(value) && typeof value.text === 'string')
    return value.text || null;
  return null;
}

/** A field that names a record by id, which a person does not read. */
const ID_KEY = /id$/i;

/** The German names of a result's numbers, which a bare figure does not say. */
const NUMBER_LABELS: Readonly<Record<string, string>> = {
  bestand: 'Bestand',
  verfuegbar: 'verfügbar',
  packungsmenge: 'Packungsmenge',
  basismenge: 'Basismenge',
  auftraege: 'Aufträge',
};

export type ToolDetailLines = {
  /** The input the tool ran with: one line per field. */
  input: string[];
  /** The records it found: their visible fields, a line per nested record, and a link into the app where one leads. */
  entries: { text: string; details: string[]; href: string | null }[];
  /** How many matched in all, when the tool says so. */
  total: number | null;
};

type JsonRecord = { [key: string]: Json | undefined };

const isResultRecord = (value: Json | undefined): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && typeof value.text !== 'string';

/** A record's visible fields on one line, without ids and links. */
function fieldsOf(record: JsonRecord): string {
  return Object.entries(record)
    .flatMap(([key, value]) => {
      if (key === 'link' || ID_KEY.test(key)) return [];
      if (typeof value === 'number') return [`${NUMBER_LABELS[key] ?? key}: ${value}`];
      return [resultText(value) ?? []].flat();
    })
    .join(' · ');
}

/** One record of a result: its fields, a line per record of a nested list (an Einsatzort, a supplier's terms), its link. */
function entryLine(record: JsonRecord): ToolDetailLines['entries'][number] {
  const details = Object.values(record).flatMap((value) =>
    Array.isArray(value) ? value.filter(isResultRecord).map(fieldsOf).filter(Boolean) : [],
  );
  const link = resultText(record.link);
  return { text: fieldsOf(record), details, href: link ? sameOriginTarget(link) : null };
}

/** What an opened tool row lists from its stored input and result. */
export function toolDetailLines(detail: {
  input?: Json | undefined;
  result?: Json | undefined;
}): ToolDetailLines {
  const input =
    detail.input && typeof detail.input === 'object' && !Array.isArray(detail.input)
      ? Object.entries(detail.input).flatMap(([key, value]) => {
          const shown = Array.isArray(value)
            ? value.map(resultText).filter(Boolean).join(', ')
            : resultText(value);
          return shown ? [`${key}: ${shown}`] : [];
        })
      : [];
  const result =
    detail.result && typeof detail.result === 'object' && !Array.isArray(detail.result) ? detail.result : {};
  const entries = Object.values(result).flatMap((value) =>
    Array.isArray(value) ? value.filter(isResultRecord).map(entryLine) : [],
  );
  return { input, entries, total: typeof result.gesamt === 'number' ? result.gesamt : null };
}
