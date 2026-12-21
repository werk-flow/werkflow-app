import 'server-only';

import { type ToolResultPart, type ToolSet, tool } from 'ai';

import type { ToolValue } from '@/lib/ai/context';
import type { AiTokenUsage } from '@/lib/ai/cost';
import type { AiSubject } from '@/lib/ai/subject';
import type { AiFieldCheck, AiPageLink, AiReceiptCard, AiToolControl } from '@/lib/ai/thread-types';
import { logError } from '@/lib/logging';
import { isUuid } from '@/lib/validation/uuid';
import type { ActionContext } from '@/lib/org/action-context';
import type { OrgRole } from '@/lib/roles';
import type { Json } from '@werkflow/database-types';
import type { z } from '@/lib/zod';

// The one way to give WerkFlow KI a tool (B2 of werk-flow/werkflow-planning#20,
// docs/technical/security.md, "Add an agent tool"). eslint.config.mjs bans the
// AI SDK's tool helpers everywhere else, and lib/ai/tools/registry.test.ts walks
// the registry for identity keys, length caps and boundary cases.

/**
 * The data classes a tool may return. Personnel, health, time, Zeitkonto,
 * payroll and bank data have no class here, so no tool can declare them (B6).
 */
type AiToolDataClass =
  | 'work'
  | 'customer'
  | 'staff-name'
  | 'absence'
  | 'article'
  | 'price'
  | 'commercial'
  | 'document'
  | 'evidence'
  | 'equipment';

/**
 * A tool's answer. Only `ok` carries data; every other status is a stable
 * code, with a fixed German sentence of the harness when the person can act on it.
 */
export type AiToolResult =
  | {
      status: 'ok';
      value: ToolValue;
      /** What the call's row says of a read that ran: written here from what it read, never by the model. */
      shown?: AiToolShown;
    }
  | {
      status: 'confirm';
      card: AiApprovalProposal;
      /** What the approval binds instead of the input, for a tool with an `approval` binding. */
      bound?: Json;
    }
  | { status: 'refused' | 'failed'; message?: string };

/**
 * The line under a finished read's label, such as „3 Aufträge gefunden“, and the page of the record it read.
 * The tool read that record with the caller's context, so the caller may open its page.
 */
export type AiToolShown = { summary: string; source?: AiPageLink };

/**
 * A running phrase that names its object when the input carries a readable one, never a bare id: the panel
 * names its record by id. `fallback` says what the tool does without an object.
 */
export function namedDoing(
  object: string | undefined,
  named: (object: string) => string,
  fallback: string,
): string {
  return object && !isUuid(object) ? named(object) : fallback;
}

/** A read of one record that found none. */
export const NOTHING_FOUND: AiToolShown = { summary: 'Nicht gefunden' };

/**
 * A read of one record: its number and title, and its page as `kind` and number name it: „Auftrag A-12“.
 * The tool read it with the caller's context, as the page does.
 */
export function recordLine(
  kind: string,
  record: { number: string | null; title: string | null },
  href: string,
): AiToolShown {
  const summary = [record.number, record.title].filter(Boolean).join(' · ');
  return {
    summary: summary || kind,
    source: { label: record.number ? `${kind} ${record.number}` : kind, href },
  };
}

/** A find's line: how many records matched in all, in its noun's number: „Keine Kunden gefunden“, „1 Kunde gefunden“. */
export function foundLine(total: number, one: string, many: string): AiToolShown {
  return { summary: `${total === 0 ? 'Keine' : total} ${total === 1 ? one : many} gefunden` };
}

/**
 * What a confirm tool's card shows (B7): a title and the validated values,
 * each as the person reads it, never model prose; a note's change shows its
 * removed and added lines as a diff (`memory`); a goods receipt adds its
 * lines, which the person may correct (`goods_receipt`). The change waits for
 * the person's approval (lib/ai/approvals.ts).
 */
export type AiApprovalProposal = {
  title: string;
  fields: { label: string; value: string; change?: 'added' | 'removed'; check?: AiFieldCheck }[];
  kind?: 'memory' | 'goods_receipt';
  receipt?: AiReceiptCard;
};

/**
 * A confirm tool whose approval binds the records `execute` resolved, not the
 * model's input, and which the person may correct on the card. The database
 * function gets `{ arguments, correction }`, with `staged` when the binding stages work, and
 * checks the correction again.
 */
type AiApprovalBinding = {
  /** The arguments the approval binds: `execute`'s `bound`, parsed again before every decision. */
  input: z.ZodType;
  /** What the card lets the person change, parsed from the decision. */
  correction: z.ZodType;
  /** Whether a parsed correction changes only what the card lets the person change. */
  fits: (bound: unknown, correction: unknown) => boolean;
  /**
   * Work an approve needs before its transaction, such as a copy of a file the database registers
   * in it: the result goes to the database function as `staged`. 'gone' when it can never be
   * done, such as a removed file: `staged` is null, which the function refuses. 'failed' when it
   * may work on a retry: the decision is refused and the card keeps waiting. `unstage` removes
   * the work when the change did not run.
   */
  stage?: (ctx: ActionContext, bound: unknown) => Promise<AiApprovalStage | 'gone' | 'failed'>;
};

/** What a binding staged for one approve, and how to take it back. */
export type AiApprovalStage = { staged: Json; unstage: () => Promise<void> };

/** Ledgers one model call of a tool at its usage and outcome; false when the ledger could not take it. */
export type AiModelCallRecord = (
  usage: AiTokenUsage,
  outcome: string,
  promptVersion: string,
) => Promise<boolean>;

/** What the harness gives one tool call besides the caller: never a value the model chose (B3). */
export type AiToolRun = {
  /** The turn's thread, whose author is the caller. */
  threadId: string;
  /**
   * The call's row in the thread, which is also its ledger key: a draft tool
   * keys its write by it, so a repeat of the call answers the first write.
   */
  callKey: string;
  /** The page object the turn's message names (B8), from the request, never from the model; or null. */
  subject: AiSubject | null;
  /**
   * The sequence of the person's message that started the turn: the tool reads
   * only what the thread held before it, never a later message's file.
   */
  beforeSequence: number;
  /** Aborts when the person stops the answer, loses the thread, or the turn's time is up. */
  signal: AbortSignal;
  /**
   * A long read calls it as it goes, such as on each part of a model call's
   * stream: the turn saves its answer at most every save interval, which is how
   * it hears a stop or a lost thread and aborts `signal`.
   */
  progress: () => void;
  /** Whether the turn has a model call left: a tool checks it before it reads what it would send. */
  canCallModel: () => boolean;
  /** Bytes a successful result may still use, after earlier results and the refusal margin. */
  remainingResultBytes: () => number;
  /**
   * Reads the turn's gate (switch, stop, access) and the caller's role again:
   * whether the tool may send anything to a model now. `modelCall` reads it too.
   */
  admit: () => Promise<boolean>;
  /**
   * Runs one model call of the tool, such as the quarantined extractor's, under
   * the turn's cap and its reservation; `call` ledgers it through `record`, and
   * the run settles only after `call` ended. `over_cap` when the turn has no call
   * left; `stopped` when the turn, read again just before, may take no model call.
   */
  modelCall: <T>(call: (record: AiModelCallRecord) => Promise<T>) => Promise<T | 'over_cap' | 'stopped'>;
};

type AiToolSpec<Name extends string, Input> = {
  /** What the model calls: lowercase German words joined by `_`. */
  name: Name;
  /** What the person reads in the thread. */
  label: string;
  /**
   * What the answer's progress says while the call runs, a verb first, from the validated input: it names its
   * object where the input carries a readable one („Liest Auftrag A-12“), else stays general (`namedDoing`).
   * Every tool with a tool row has one (lib/ai/tools/registry.test.ts); a harness tool shows as its question
   * or list instead.
   */
  doing?: (input: Input) => string;
  /** What the model reads: when to call the tool and what it returns. */
  description: string;
  /** A strict object schema with a length cap on every string and list; no identity key (B3). */
  input: z.ZodType<Input>;
  /** Who gets the tool (B6); the domain reader's own role and object checks still run. */
  roles: readonly OrgRole[];
  /** What a tool may do (B1): read, write a draft a person finishes, or ask first. No level reaches outside. */
  control: AiToolControl;
  /**
   * A harness tool's row in the thread: its validated input is a question
   * with options or the turn's to-do list. Every other tool's call shows as a
   * tool row.
   */
  shows?: 'question' | 'todo_list';
  /** Where the call is recorded: a read writes only the run ledger's row; a change also its object's history (B19). */
  audit: 'ledger' | 'domain_history';
  /**
   * A read repeats safely; a confirmed change runs under its approval's id; a
   * draft writes under its call's key (`callKey`).
   */
  idempotency: 'not_needed' | 'approval_key' | 'call_key';
  dataClasses: readonly AiToolDataClass[];
  /** A memory write is removed for the rest of a turn that read untrusted text (B10). */
  writesMemory: boolean;
  /** A confirm tool whose approval binds what it resolved, and which the person corrects on its card. */
  approval?: AiApprovalBinding;
  /** Runs the page's own reader with the caller's context; never with an id the model names as identity. */
  execute: (input: Input, ctx: ActionContext, run: AiToolRun) => Promise<AiToolResult>;
  /**
   * A confirm tool's follow-up once the database ran its approved change
   * (decide_ai_card, which dispatches by the tool's name): what the button's
   * action does after its write, such as a usage event and the revalidated page.
   */
  approved?: (ctx: ActionContext) => void;
};

const DEFINED: unique symbol = Symbol('defined tool');

export type AiTool<Name extends string = string> = Readonly<
  Omit<AiToolSpec<Name, unknown>, 'execute' | 'input' | 'doing'>
> & {
  readonly inputSchema: z.ZodType;
  /** The running phrase for an input, parsed first; null when the input does not parse. */
  readonly doing?: (input: unknown) => string | null;
  /** Parses the input and checks the role before the tool's own execute runs. */
  readonly execute: (input: unknown, ctx: ActionContext, run: AiToolRun) => Promise<AiToolResult>;
  readonly [DEFINED]: true;
};

/** Defines one tool; lib/ai/tools/registry.ts lists every defined tool. */
export function defineTool<const Name extends string, Input>(spec: AiToolSpec<Name, Input>): AiTool<Name> {
  const { input: inputSchema, execute, doing, ...fields } = spec;
  return {
    ...fields,
    inputSchema,
    ...(doing && {
      doing: (input: unknown) => {
        const parsed = inputSchema.safeParse(input);
        return parsed.success ? doing(parsed.data) : null;
      },
    }),
    [DEFINED]: true,
    async execute(input, ctx, run) {
      // The harness offers a tool only to its roles; this refuses a caller it reaches anyway.
      if (!spec.roles.includes(ctx.role)) return { status: 'refused' };
      const parsed = inputSchema.safeParse(input);
      if (!parsed.success) return { status: 'refused' };
      try {
        return await execute(parsed.data, ctx, run);
      } catch (error) {
        logError(`aiTool ${spec.name}: read failed`, error);
        return { status: 'failed' };
      }
    },
  };
}

/** Runs one call of an offered tool: the harness's checks, ledger row and output. */
type ToolRunner = (
  tool: AiTool,
  input: unknown,
  toolCallId: string,
  signal: AbortSignal | undefined,
) => Promise<ToolResultPart['output']>;

/** The tools of one model step as the AI SDK takes them; each call goes through `run`. */
export function toToolSet(tools: readonly AiTool[], run: ToolRunner): ToolSet {
  return Object.fromEntries(
    tools.map((entry) => [
      entry.name,
      tool({
        description: entry.description,
        inputSchema: entry.inputSchema,
        execute: (input: unknown, options) => run(entry, input, options.toolCallId, options.abortSignal),
        toModelOutput: ({ output }) => output,
      }),
    ]),
  );
}
