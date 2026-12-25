import type { ToolCallBody } from '@/lib/ai/thread-rows';
import type { AiSubject } from '@/lib/ai/subject';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// The shapes the chat page reads (lib/ai/thread-reads.ts) and renders
// (components/ki/), and the inputs of its background reads.

/**
 * A panel's page object as a message names it (lib/ai/subject.ts, B8): its kind
 * and id, and an offer's loaded content version; no text and no other key.
 */
export const aiSubjectSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('auftrag'), id: uuidSchema }),
  z.strictObject({
    kind: z.literal('angebot'),
    id: uuidSchema,
    version: z.number().int().positive().max(2_147_483_647).optional(),
  }),
]) satisfies z.ZodType<AiSubject>;

/** A change that waits for its author: the key of its row and when it expires. */
export type AiWaitingChange = { key: string; expiresAt: string };

/**
 * A thread in the list: its last message as one line of plain text, and its changes that wait for its author
 * („Wartet auf dich“ while one has not expired). Changes, not a flag, so rows the page read later judge only
 * the changes they hold, one beyond them still waits, and one that expires stops waiting.
 */
export type AiThreadSummary = {
  id: string;
  title: string | null;
  /** When the chat began, which its header shows beside the title; null while this page does not know it. */
  createdAt: string | null;
  updatedAt: string;
  preview: string | null;
  waiting: AiWaitingChange[];
};

/** What a thread is called before its first message names it. */
export const UNTITLED_THREAD = 'Neuer Chat';

/** The chat page's address of a thread, or of a new chat. */
export function kiThreadHref(threadId: string | null): string {
  return threadId ? `/ki?chat=${threadId}` : '/ki';
}

type AiChatItem = {
  /** The item's idempotency key: the live turn uses it too, so a message keeps its place when it is saved. */
  key: string;
  sequence: number;
  status: 'streaming' | 'complete' | 'failed' | 'cancelled';
  text: string;
  /** Why an answer ended early, in German; null for a whole answer. */
  failure: string | null;
  /** When the server saved the item, by its clock; absent until the server gave it, which shows no time. */
  at?: string | undefined;
};

/** A file in a thread: the person's upload, or a file WerkFlow KI made (a KI-Entwurf until a person takes it). */
export type AiChatFile = {
  fileId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  pages: number | null;
  origin: 'upload' | 'agent';
};

/** A typed item of the timeline: a message, or a file whose bytes load only when it is opened. */
export type AiChatMessage =
  | (AiChatItem & { role: 'user' | 'assistant' })
  | (AiChatItem & { role: 'file'; file: AiChatFile });

/** What a tool may do (B1): its row's icon. */
export type AiToolControl = 'read' | 'draft' | 'confirm';

/** How a tool call ended: only `ok` ran the tool to its result. */
export type AiToolOutcome = 'ok' | 'refused' | 'failed' | 'not_run';

type RowBase = {
  key: string;
  sequence: number;
  status: AiChatItem['status'];
  /** Each write of a row raises it: of two copies, the higher one is newer. */
  revision: number;
};

/** Where a WerkFlow KI change stands: it waits for its author, ran once, or never will. */
export type AiApprovalState = 'pending' | 'executed' | 'denied' | 'failed' | 'expired';

/** The units a receipt line books in: the order line's order unit or its base unit. */
export const AI_RECEIPT_UNITS = ['bestellt', 'basis'] as const;
/** The most characters a receipt card's line label, mark or note holds (lib/ai/thread-rows.ts reads no longer one). */
export const AI_RECEIPT_TEXT_MAX = 300;
export type AiReceiptUnit = (typeof AI_RECEIPT_UNITS)[number];

/**
 * A goods receipt's line on its card (werk-flow/werkflow-planning#544): the
 * order line as recorded, the proposed quantity and unit, which the person
 * may correct, and every doubt, such as a quantity the PDF prints otherwise.
 */
export type AiReceiptLine = {
  orderLineId: string;
  label: string;
  quantity: number;
  unit: AiReceiptUnit;
  /** The order unit's label and how many base units one is, or null when the line has none. */
  orderUnit: { label: string; factor: number } | null;
  baseUnit: string;
  /** What is still open, in the base unit. */
  open: number;
  marks: string[];
};
export type AiReceiptCard = { lines: AiReceiptLine[]; notes: string[] };

/**
 * A value on a card the person must compare with its source before using it (decision 48 of
 * werk-flow/werkflow-planning#20): a document or an answer may carry an attacker's phone number or address.
 */
export const AI_FIELD_CHECKS = ['phone', 'email'] as const;
export type AiFieldCheck = (typeof AI_FIELD_CHECKS)[number];

/**
 * A confirm tool's change as its card shows it (B7): the validated values,
 * never model prose, and what the change made once it ran.
 */
export type AiApprovalCard = {
  id: string;
  state: AiApprovalState;
  expiresAt: string;
  title: string;
  /** A note's change marks its removed and added lines; a contact a document may have planted, its check. */
  fields: {
    label: string;
    value: string;
    change?: 'added' | 'removed' | undefined;
    check?: AiFieldCheck | undefined;
  }[];
  /** A change of the person's note, which the card words as remembering rather than creating; or a goods receipt. */
  kind?: 'memory' | 'goods_receipt' | undefined;
  receipt?: AiReceiptCard | undefined;
  result: AiPageLink | null;
};

/** A tool call: its summary only; its input and result load when the row opens (brief non-negotiable 5). */
export type AiToolRow = RowBase & {
  role: 'tool';
  label: string;
  control: AiToolControl;
  outcome: AiToolOutcome | null;
  hasDetail: boolean;
  /** A confirm tool's card; null for every other call. */
  approval: AiApprovalCard | null;
  /** What the call does while it runs, as its tool names it: „Liest den Auftrag“; null when its tool names nothing. */
  doing: string | null;
  /** What a finished read found, from its own result; null for every other call. */
  summary: string | null;
  /** The page of the record a finished read read, which the caller may open; null when it read none. */
  source: AiPageLink | null;
  jobs?: ToolCallBody['jobs'];
};

/** A link to a page of WerkFlow. */
export type AiPageLink = { label: string; href: string };

/** A question of the agent with the answers it offers; the person's answer is their next message. */
export type AiQuestionRow = RowBase & { role: 'question'; question: string; options: string[] };

/** The agent's plan for the turn, ticked off as it goes. */
export type AiTodoRow = RowBase & { role: 'todo'; steps: { text: string; done: boolean }[] };

export type AiThreadRow = AiToolRow | AiQuestionRow | AiTodoRow;

/** One entry of the timeline: a message or a row of the agent's work. */
export type AiThreadEntry = AiChatMessage | AiThreadRow;

/** A thread's latest entries, oldest first; `hasOlder` when earlier ones were left out. */
export type AiThreadWindow = { messages: AiThreadEntry[]; hasOlder: boolean };

/** What a chat's header names it by, for a chat opened beyond the history the list has read. */
export type AiThreadHeading = { id: string; title: string | null; createdAt: string | null };

export const aiThreadPageInput = z.object({
  organizationId: uuidSchema,
  /** The last thread of the page before, by both sort keys, so threads of one instant are not skipped. */
  before: z.object({ updatedAt: z.string().datetime({ offset: true }), id: uuidSchema }).optional(),
});

export const aiThreadWindowInput = z
  .object({
    organizationId: uuidSchema,
    threadId: uuidSchema,
    /** The sequence of the oldest message already shown. */
    beforeSequence: z.number().int().positive().optional(),
    /** A catch-up from the live channel's cursor: the messages from this sequence on (lib/ai/live/follow.ts). */
    afterSequence: z.number().int().positive().optional(),
  })
  .refine((input) => input.beforeSequence === undefined || input.afterSequence === undefined);

/** The changes one turn may propose: they share one card and its one decision. */
export const AI_APPROVALS_PER_CARD = 10;

/** The person's decision on the pending changes of one card. */
export const aiApprovalDecisionSchema = z.object({
  organizationId: uuidSchema,
  threadId: uuidSchema,
  approvalIds: z.array(uuidSchema).min(1).max(AI_APPROVALS_PER_CARD),
  decision: z.enum(['approve', 'deny']),
  /** What the person corrected on the card, by approval; its tool parses and checks it. */
  corrections: z
    .record(uuidSchema, z.unknown())
    .refine((entries) => Object.keys(entries).length <= AI_APPROVALS_PER_CARD)
    .optional(),
});

/** A tool row's input and result, which load only when the person opens the row. */
export const aiToolDetailInput = z.object({
  organizationId: uuidSchema,
  threadId: uuidSchema,
  key: z.string().min(1).max(200),
});
