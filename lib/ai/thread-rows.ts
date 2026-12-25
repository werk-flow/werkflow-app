import {
  AI_FIELD_CHECKS,
  AI_RECEIPT_TEXT_MAX,
  AI_RECEIPT_UNITS,
  type AiThreadRow,
} from '@/lib/ai/thread-types';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// The rows of a WerkFlow KI thread besides its messages (werk-flow/werkflow-planning#533):
// tool calls, questions and to-do lists. The harness writes their bodies
// (lib/ai/tools/tool-calls.ts), the thread window reads them back
// (lib/ai/thread-reads.ts), and the live channel and the turn's stream carry
// the rows. A body holds the summary and any matches shown in the answer.
// The full input and result load when the person opens the row.

const revision = z.number().int().positive();
const status = z.enum(['streaming', 'complete', 'failed', 'cancelled']);
const outcome = z.enum(['ok', 'refused', 'failed', 'not_run']);
const control = z.enum(['read', 'draft', 'confirm']);
const step = z.object({ text: z.string().max(500), done: z.boolean() });
/**
 * A link only to a page of WerkFlow, never elsewhere: a path of ids and record numbers such as AUF-2026-0138,
 * without a dot, a query or a percent escape, which a URL could resolve into a `..` segment.
 */
export const pageLink = z.object({
  label: z.string().max(200),
  href: z.string().regex(/^\/[A-Za-z0-9/_-]{1,200}$/),
});

export const jobMatches = z.object({
  total: z.number().int().positive(),
  rows: z
    .array(
      pageLink.extend({
        href: pageLink.shape.href.regex(/^\/auftraege(\/(projekt\/)?[A-Za-z0-9_-]+)?$/),
        number: z.string().max(100),
        customer: z.string().max(100),
        place: z.string().max(80),
        project: z.boolean(),
        waitingSince: z.iso.date().optional(),
        planningId: uuidSchema.optional(),
      }),
    )
    .min(1)
    .max(10),
});

const approvalSchema = z.object({
  id: z.string().max(100),
  state: z.enum(['pending', 'executed', 'denied', 'failed', 'expired']),
  expiresAt: z.string().max(100),
  title: z.string().max(300),
  fields: z
    .array(
      z.object({
        label: z.string().max(100),
        value: z.string().max(2000),
        change: z.enum(['added', 'removed']).optional(),
        check: z.enum(AI_FIELD_CHECKS).optional(),
      }),
    )
    .max(20),
  kind: z.enum(['memory', 'goods_receipt']).optional(),
  receipt: z
    .object({
      lines: z
        .array(
          z.object({
            orderLineId: z.string().max(100),
            label: z.string().max(AI_RECEIPT_TEXT_MAX),
            quantity: z.number(),
            unit: z.enum(AI_RECEIPT_UNITS),
            orderUnit: z.object({ label: z.string().max(40), factor: z.number().positive() }).nullable(),
            baseUnit: z.string().max(40),
            open: z.number(),
            marks: z.array(z.string().max(AI_RECEIPT_TEXT_MAX)).max(5),
          }),
        )
        .max(50),
      notes: z.array(z.string().max(AI_RECEIPT_TEXT_MAX)).max(5),
    })
    .optional(),
  // A link only to a page of WerkFlow, never elsewhere.
  result: pageLink.nullable().default(null),
});
const toolCallBodySchema = z.object({
  revision,
  label: z.string().max(200),
  control,
  outcome: outcome.optional(),
  detail: z.boolean().optional(),
  approval: approvalSchema.optional(),
  /** What the running call does, as its tool names it: „Liest den Auftrag“. */
  doing: z.string().max(200).optional(),
  /** What the finished read found, from its own result: „3 Aufträge gefunden“. */
  summary: z.string().max(200).optional(),
  /** The page of the record it read, which the caller may open. */
  source: pageLink.optional(),
  jobs: jobMatches.optional(),
});
const questionBodySchema = z.object({
  revision,
  question: z.string().max(1000),
  options: z.array(z.string().max(200)).max(8),
});
const todoBodySchema = z.object({ revision, steps: z.array(step).max(20) });

export type ToolCallBody = z.infer<typeof toolCallBodySchema>;
export type QuestionBody = z.infer<typeof questionBodySchema>;
export type TodoBody = z.infer<typeof todoBodySchema>;

type StoredItem = {
  idempotency_key: string;
  sequence: number;
  kind: string;
  status: AiThreadRow['status'];
  body: unknown;
};

/** A stored row as the timeline shows it; null for a message or a body this build cannot read. */
export function rowFromItem(item: StoredItem): AiThreadRow | null {
  const base = { key: item.idempotency_key, sequence: item.sequence, status: item.status };
  if (item.kind === 'tool_call') {
    const parsed = toolCallBodySchema.safeParse(item.body);
    if (!parsed.success) return null;
    const { detail, approval, doing, summary, source, ...body } = parsed.data;
    return {
      ...base,
      ...body,
      role: 'tool',
      outcome: body.outcome ?? null,
      hasDetail: detail ?? false,
      approval: approval ?? null,
      doing: doing ?? null,
      summary: summary ?? null,
      source: source ?? null,
    };
  }
  if (item.kind === 'question') {
    const parsed = questionBodySchema.safeParse(item.body);
    return parsed.success ? { ...base, ...parsed.data, role: 'question' } : null;
  }
  if (item.kind === 'todo_list') {
    const parsed = todoBodySchema.safeParse(item.body);
    return parsed.success ? { ...base, ...parsed.data, role: 'todo' } : null;
  }
  return null;
}

const rowBase = { key: z.string().min(1).max(200), sequence: z.number().int().positive(), status, revision };

/** A row as the live channel and the turn's stream carry it. */
export const aiThreadRowSchema = z.discriminatedUnion('role', [
  z.object({
    ...rowBase,
    role: z.literal('tool'),
    label: z.string(),
    control,
    outcome: outcome.nullable(),
    hasDetail: z.boolean(),
    approval: approvalSchema.nullable(),
    doing: z.string().max(200).nullable().default(null),
    summary: z.string().max(200).nullable().default(null),
    source: pageLink.nullable().default(null),
    jobs: jobMatches.optional(),
  }),
  z.object({ ...rowBase, role: z.literal('question'), question: z.string(), options: z.array(z.string()) }),
  z.object({ ...rowBase, role: z.literal('todo'), steps: z.array(step) }),
]);
