'use client';

import { statusMarkColor } from '@/components/auftraege/status-classes';
import { Brain, CircleCheck, CircleSlash, Clock, Inbox, PackageCheck, TriangleAlert } from 'lucide-react';
import { useState } from 'react';

import { KiGoodsReceiptLines } from '@/components/ki/ki-goods-receipt-lines';
import { ChatProposal, ChatProposalChange } from '@/components/shared/chat-proposal';
import { Card } from '@/components/ui/card';
import { ErrorText } from '@/components/ui/error-text';
import { TextLink } from '@/components/ui/text-link';
import { useServerAction } from '@/hooks/use-server-action';
import { useWallClockTick } from '@/hooks/use-wall-clock-tick';
import { describeFailure } from '@werkflow/copy/action-messages';
import { type DecideKiChangesResult, decideKiChanges } from '@/lib/ai/approval-actions';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import type { AiApprovalCard, AiThreadRow, AiToolRow } from '@/lib/ai/thread-types';
import {
  type ReceiptEdits,
  type ReceiptLineInput,
  proposedInputs,
  receiptCorrection,
} from '@/lib/ui/ki-goods-receipt';
import { KI_FIELD_CHECK_NOTES } from '@/lib/ui/ki-notes';
import { approvalShownState } from '@/lib/ui/ki-rows';
import { cn } from '@/lib/utils';

// WerkFlow KI's changes on a card (B7 of werk-flow/werkflow-planning#20, #536):
// the values its tool validated, never model prose. Each value shows as plain
// text with its line breaks, exactly as it will be stored: no Markdown, so a
// link or emphasis can hide nothing. Nothing changes before the person approves.

const DECISION_FAILED = 'Deine Entscheidung konnte nicht gespeichert werden. Versuch es noch einmal.';
const DECISION_FAILURES = {
  load_failed: DECISION_FAILED,
  not_found: 'Diese Änderung gibt es nicht mehr.',
  not_authorized: 'Du darfst diese Änderung nicht bestätigen.',
  card_changed: 'Die Karte hat sich geändert. Prüf sie noch einmal.',
  decided: 'Diese Karte wurde in einem anderen Fenster schon entschieden.',
  disabled: `${AI_PRODUCT_NAME} ist ausgeschaltet. Erledige die Änderung selbst oder lehne sie ab.`,
};

const STATE = {
  executed: { icon: CircleCheck, text: 'Angelegt' },
  denied: { icon: CircleSlash, text: 'Abgelehnt' },
  failed: { icon: TriangleAlert, text: 'Nicht angelegt. Leg es selbst an.' },
  expired: { icon: Clock, text: 'Abgelaufen, nichts angelegt' },
} as const;
// A note's change is remembered, not created, and a goods receipt is booked: their cards say so.
const KIND_TEXT = {
  memory: {
    executed: 'Gemerkt',
    denied: STATE.denied.text,
    failed: 'Nicht gemerkt. Die Notiz hat sich geändert oder ist voll.',
    expired: 'Abgelaufen, nichts gemerkt',
  },
  goods_receipt: {
    executed: 'Gebucht',
    denied: STATE.denied.text,
    failed: 'Nicht gebucht. Buch den Wareneingang auf der Bestellung.',
    expired: 'Abgelaufen, nichts gebucht',
  },
} as const;
const CORRECTION_INVALID = 'Gib jede Menge als positive Zahl mit höchstens drei Nachkommastellen ein.';
// What the waiting card still is not: its records created, the person's note changed, or a receipt booked.
const STATUS = {
  record: 'noch nicht angelegt',
  memory: 'noch nicht gemerkt',
  both: 'noch nicht angelegt',
  receipt: 'noch nicht gebucht',
} as const;
const RECEIPT_CHECK = 'Prüf jede Menge und Einheit am Lieferschein und korrigiere sie hier.';
function introOf(approvals: readonly AiApprovalCard[]): keyof typeof STATUS {
  if (approvals.some((approval) => approval.kind === 'goods_receipt')) return 'receipt';
  const memory = approvals.filter((approval) => approval.kind === 'memory').length;
  return memory === 0 ? 'record' : memory === approvals.length ? 'memory' : 'both';
}
const CHANGE = {
  added: { sign: '+', tone: 'bg-success-soft text-success-soft-foreground' },
  removed: { sign: '−', tone: 'bg-destructive-soft text-destructive-soft-foreground line-through' },
} as const;

type ReceiptEditing = {
  inputs: Readonly<Record<string, ReceiptLineInput>>;
  onChange: (orderLineId: string, input: ReceiptLineInput) => void;
  disabled: boolean;
};

/**
 * The inputs of each waiting goods receipt: the proposal's, with what the person changed (`edits`), and
 * the corrections a decision sends: none for an unchanged receipt, 'invalid' for an unreadable quantity.
 */
function useReceiptCorrections(
  approvals: readonly AiApprovalCard[],
  disabled: boolean,
  edits: ReceiptEdits,
  onEdit: (approvalId: string, orderLineId: string, input: ReceiptLineInput) => void,
): {
  editing: (approval: AiApprovalCard) => ReceiptEditing | undefined;
  corrections: () => Record<string, Record<string, unknown>[] | 'invalid'>;
} {
  const inputsOf = (approval: AiApprovalCard): Readonly<Record<string, ReceiptLineInput>> =>
    approval.receipt ? { ...proposedInputs(approval.receipt.lines), ...edits[approval.id] } : {};
  return {
    editing: (approval: AiApprovalCard): ReceiptEditing | undefined =>
      approval.receipt && {
        inputs: inputsOf(approval),
        disabled,
        onChange: (orderLineId, input) => onEdit(approval.id, orderLineId, input),
      },
    corrections: () =>
      Object.fromEntries(
        approvals.flatMap((approval) => {
          const correction = approval.receipt
            ? receiptCorrection(approval.receipt.lines, inputsOf(approval))
            : null;
          return correction === null ? [] : [[approval.id, correction]];
        }),
      ),
  };
}

/** A change's glyph, and what confirming it does: a record tool's label names its creation. */
function changeOf(row: AiToolRow, approval: AiApprovalCard): { icon: React.JSX.Element; verb: string } {
  if (approval.kind === 'memory') return { icon: <Brain aria-hidden="true" />, verb: 'Merken' };
  if (approval.kind === 'goods_receipt')
    return { icon: <PackageCheck aria-hidden="true" />, verb: 'Wareneingang buchen' };
  return { icon: <Inbox aria-hidden="true" />, verb: row.label };
}

/**
 * A change's values as its tool validated them, each label beside its value at every width, the labels in
 * one column: on the phone at least the mockup's 72 px and at most 6.5rem, where a long label breaks by its
 * syllables, as the mockup's narrow labels leave the value room; on the desktop as wide as the longest. A note's change shows its
 * removed and added line.
 */
function KiValues({ approval }: { approval: AiApprovalCard }): React.JSX.Element {
  return (
    <dl className="grid grid-cols-[fit-content(6.5rem)_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm md:grid-cols-[auto_minmax(0,1fr)]">
      {approval.fields.map((field) => (
        <div key={field.label} className="contents">
          <dt className="min-w-18 hyphens-auto text-muted-foreground">{field.label}</dt>
          <dd
            className={cn(
              'min-w-0 break-words whitespace-pre-wrap',
              field.change && cn('rounded-sm px-1', CHANGE[field.change].tone),
            )}
          >
            {field.change && <span aria-hidden="true">{CHANGE[field.change].sign} </span>}
            {field.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A decided change: its title, its values, and what became of it. */
function KiChange({ approval, now }: { approval: AiApprovalCard; now: number }): React.JSX.Element {
  const state = approvalShownState(approval, now);
  const shown = state === 'pending' ? null : STATE[state];
  const kind = approval.kind;
  const text = state === 'pending' ? null : kind ? KIND_TEXT[kind][state] : STATE[state].text;
  return (
    <div className="space-y-2">
      <p className="font-medium break-words whitespace-pre-wrap">{approval.title}</p>
      <KiValues approval={approval} />
      {approval.receipt && (
        <KiGoodsReceiptLines lines={approval.receipt.lines} notes={approval.receipt.notes} />
      )}
      {shown && (
        <p
          className={cn('flex flex-wrap items-center gap-x-2 text-sm', statusMarkColor('aiApproval', state))}
        >
          <shown.icon className="size-4 shrink-0" aria-hidden="true" />
          {text}
          {state === 'executed' && approval.result && (
            <TextLink href={approval.result.href} prefetch={false}>
              {approval.result.label}
            </TextLink>
          )}
        </p>
      )}
    </div>
  );
}

type Decide = {
  organizationId: string;
  threadId: string;
  failure: string | null;
  /** The approval on its way, which its holder keeps through a remount. */
  pending: boolean;
  /** The composer holds a message, whose sending declines the card: it is the view's primary action. */
  drafting: boolean;
  /** The person's receipt corrections, which its holder keeps through a remount. */
  receiptEdits: ReceiptEdits;
  onReceiptEdit: (approvalId: string, orderLineId: string, input: ReceiptLineInput) => void;
  onStart: () => void;
  onDecided: (rows: AiThreadRow[]) => void;
  onSettled: (failure: string | null) => void;
  onEdit: () => void;
};

/** What to read before confirming: the receipt's own doubts, and each value a document may have planted. */
function proposalNotes(approvals: readonly AiApprovalCard[]): string[] {
  const notes = [
    ...(introOf(approvals) === 'receipt' ? [RECEIPT_CHECK] : []),
    ...approvals.flatMap((approval) => approval.receipt?.notes ?? []),
    ...approvals.flatMap((approval) =>
      approval.fields.flatMap((field) => (field.check ? [KI_FIELD_CHECK_NOTES[field.check]] : [])),
    ),
  ];
  return [...new Set(notes)];
}

/** The waiting card: one decision for all its changes, worded as what it does, and „Ändern“. */
function KiProposal({
  rows,
  approvals,
  decide,
}: {
  rows: readonly AiToolRow[];
  approvals: readonly AiApprovalCard[];
  decide: Decide;
}): React.JSX.Element {
  const action = useServerAction(decideKiChanges);
  const receipts = useReceiptCorrections(
    approvals,
    decide.pending,
    decide.receiptEdits,
    decide.onReceiptEdit,
  );
  const [invalid, setInvalid] = useState(false);

  async function approve(): Promise<void> {
    const corrections = receipts.corrections();
    const refused = Object.values(corrections).includes('invalid');
    setInvalid(refused);
    if (refused) return;
    decide.onStart();
    const result = await action
      .run({
        organizationId: decide.organizationId,
        threadId: decide.threadId,
        approvalIds: approvals.map((approval) => approval.id),
        decision: 'approve',
        ...(Object.keys(corrections).length > 0 ? { corrections } : {}),
      })
      .catch((): DecideKiChangesResult => ({ success: false, error: 'load_failed', rows: [] }));
    // A refusal carries the card too: a change that ran before a later one failed shows as run.
    if (result.rows.length > 0) decide.onDecided(result.rows);
    decide.onSettled(
      result.success ? null : describeFailure(result.error, DECISION_FAILURES, DECISION_FAILED),
    );
  }

  const [first] = rows;
  const lead = first?.approval ? changeOf(first, first.approval) : null;
  const verb = approvals.length > 1 ? `Alle ${approvals.length} bestätigen` : (lead?.verb ?? 'Bestätigen');
  return (
    <ChatProposal
      label={`Vorschlag: ${verb}`}
      status={STATUS[introOf(approvals)]}
      notes={proposalNotes(approvals)}
      action={{
        label: verb,
        icon: lead?.icon,
        pending: decide.pending,
        secondary: decide.drafting,
        onClick: () => void approve(),
      }}
      onEdit={decide.onEdit}
      failure={<ErrorText>{invalid ? CORRECTION_INVALID : decide.failure}</ErrorText>}
    >
      {rows.flatMap((row) => {
        const approval = row.approval;
        if (!approval) return [];
        return [
          <ChatProposalChange key={approval.id} icon={changeOf(row, approval).icon} title={approval.title}>
            <KiValues approval={approval} />
            {approval.receipt && (
              <KiGoodsReceiptLines
                lines={approval.receipt.lines}
                notes={[]}
                {...(receipts.editing(approval) ?? {})}
              />
            )}
          </ChatProposalChange>,
        ];
      })}
    </ChatProposal>
  );
}

/**
 * The changes WerkFlow KI proposed in one turn, on one card below its answer. While they wait, the card
 * offers one decision for all of them and „Ändern“, which hands back to the composer: a new message
 * declines the card (start_ai_turn_declining_cards). Without `decide` it shows what became of each
 * change, or the changes while a turn runs.
 */
export function KiApprovalCard({
  rows,
  decide,
}: {
  rows: readonly AiToolRow[];
  /**
   * The thread and organization the card belongs to, where its new rows go, and the decision's
   * failure, which its holder keeps; absent unless the card waits for the person.
   */
  decide?: Decide;
}): React.JSX.Element {
  const approvals = rows.flatMap((row) => (row.approval ? [row.approval] : []));
  const until = Math.max(...approvals.map((approval) => Date.parse(approval.expiresAt)));
  const waits = approvals.some((approval) => approval.state === 'pending');
  const now = useWallClockTick(60_000, waits, until);
  if (decide) return <KiProposal rows={rows} approvals={approvals} decide={decide} />;
  return (
    <Card role="region" aria-label={`Änderung von ${AI_PRODUCT_NAME}`} className="gap-3 p-4">
      <div className="space-y-3">
        {approvals.map((approval) => (
          <KiChange key={approval.id} approval={approval} now={now} />
        ))}
      </div>
    </Card>
  );
}
