'use client';

import { statusMarkColor } from '@/components/auftraege/status-classes';
import { CircleCheck, CircleSlash, Clock, TriangleAlert } from 'lucide-react';
import { useState } from 'react';

import { KiGoodsReceiptLines } from '@/components/ki/ki-goods-receipt-lines';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Marker } from '@/components/ui/marker';
import { ErrorText } from '@/components/ui/error-text';
import { TextLink } from '@/components/ui/text-link';
import { useServerAction } from '@/hooks/use-server-action';
import { useWallClockTick } from '@/hooks/use-wall-clock-tick';
import { describeFailure } from '@werkflow/copy/action-messages';
import { type DecideKiChangesResult, decideKiChanges } from '@/lib/ai/approval-actions';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import type { AiApprovalCard, AiThreadRow, AiToolRow } from '@/lib/ai/thread-types';
import { type ReceiptLineInput, proposedInputs, receiptCorrection } from '@/lib/ui/ki-goods-receipt';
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
// What the waiting card says it will do: create records, change the person's note, or both.
const INTRO = {
  record: `${AI_PRODUCT_NAME} möchte das anlegen. Prüf vor dem Bestätigen alle Angaben.`,
  memory: `${AI_PRODUCT_NAME} möchte sich das merken. Erst wenn du bestätigst, ändert sich die Notiz.`,
  both: `${AI_PRODUCT_NAME} möchte das anlegen und sich etwas merken. Prüf vor dem Bestätigen alle Angaben.`,
  receipt: `${AI_PRODUCT_NAME} schlägt diesen Wareneingang vor. Prüf jede Menge und Einheit am Lieferschein und korrigiere sie hier. Erst wenn du bestätigst, wird gebucht.`,
} as const;
function introOf(approvals: readonly AiApprovalCard[]): keyof typeof INTRO {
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
 * What the person corrected on each waiting goods receipt, by approval and order line, and the
 * corrections a decision sends: none for an unchanged receipt, 'invalid' for an unreadable quantity.
 */
function useReceiptCorrections(
  approvals: readonly AiApprovalCard[],
  disabled: boolean,
): {
  editing: (approval: AiApprovalCard) => ReceiptEditing | undefined;
  corrections: () => Record<string, Record<string, unknown>[] | 'invalid'>;
} {
  const [inputs, setInputs] = useState(() =>
    Object.fromEntries(
      approvals.flatMap((approval) =>
        approval.receipt ? [[approval.id, proposedInputs(approval.receipt.lines)]] : [],
      ),
    ),
  );
  return {
    editing: (approval: AiApprovalCard): ReceiptEditing | undefined =>
      approval.receipt && {
        inputs: inputs[approval.id] ?? {},
        disabled,
        onChange: (orderLineId, input) =>
          setInputs((current) => ({
            ...current,
            [approval.id]: { ...current[approval.id], [orderLineId]: input },
          })),
      },
    corrections: () =>
      Object.fromEntries(
        approvals.flatMap((approval) => {
          const correction = approval.receipt
            ? receiptCorrection(approval.receipt.lines, inputs[approval.id] ?? {})
            : null;
          return correction === null ? [] : [[approval.id, correction]];
        }),
      ),
  };
}

/** One change: its title, its values, and once decided what became of it. */
function KiChange({
  approval,
  now,
  receipt,
}: {
  approval: AiApprovalCard;
  now: number;
  /** A waiting goods receipt's lines as the person set them. */
  receipt?: ReceiptEditing | undefined;
}): React.JSX.Element {
  const state = approvalShownState(approval, now);
  const shown = state === 'pending' ? null : STATE[state];
  const kind = approval.kind;
  const text = state === 'pending' ? null : kind ? KIND_TEXT[kind][state] : STATE[state].text;
  return (
    <div className="space-y-2">
      <p className="font-medium break-words whitespace-pre-wrap">{approval.title}</p>
      <dl className="grid gap-2 text-sm sm:gap-1">
        {approval.fields.map((field) => (
          <div key={field.label} className="gap-x-3 sm:grid sm:grid-cols-4">
            <dt className="text-muted-foreground">{field.label}</dt>
            <dd
              className={cn(
                'min-w-0 break-words whitespace-pre-wrap sm:col-span-3',
                field.change && cn('rounded-sm px-1', CHANGE[field.change].tone),
              )}
            >
              {field.change && <span aria-hidden="true">{CHANGE[field.change].sign} </span>}
              {field.value}
            </dd>
          </div>
        ))}
      </dl>
      {approval.receipt && (
        <KiGoodsReceiptLines
          lines={approval.receipt.lines}
          notes={approval.receipt.notes}
          {...(state === 'pending' && receipt ? receipt : {})}
        />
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

/** One decision at a time: the other button waits while one runs. */
function KiDecisionButtons({
  pending,
  count,
  onChoose,
}: {
  pending: 'approve' | 'deny' | null;
  count: number;
  onChoose: (choice: 'approve' | 'deny') => void;
}): React.JSX.Element {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button
        variant="outline"
        pending={pending === 'deny'}
        disabled={pending === 'approve'}
        onClick={() => onChoose('deny')}
      >
        Ablehnen
      </Button>
      <Button
        pending={pending === 'approve'}
        disabled={pending === 'deny'}
        onClick={() => onChoose('approve')}
      >
        {count > 1 ? `Alle ${count} bestätigen` : 'Bestätigen'}
      </Button>
    </div>
  );
}

/**
 * The changes WerkFlow KI proposed in one turn, on one card. While they wait,
 * the card stands in for the composer with one decision for all of them; in
 * the thread it shows what became of each.
 */
export function KiApprovalCard({
  rows,
  decide,
}: {
  rows: readonly AiToolRow[];
  /**
   * The thread and organization the card belongs to, where its new rows go, and the decision's
   * failure, which its holder keeps; absent for a decided card.
   */
  decide?: {
    organizationId: string;
    threadId: string;
    failure: string | null;
    /** The decision on its way, which its holder keeps through a remount. */
    pending: 'approve' | 'deny' | null;
    onStart: (choice: 'approve' | 'deny') => void;
    onDecided: (rows: AiThreadRow[]) => void;
    onSettled: (failure: string | null) => void;
  };
}): React.JSX.Element {
  const approvals = rows.flatMap((row) => (row.approval ? [row.approval] : []));
  const until = Math.max(...approvals.map((approval) => Date.parse(approval.expiresAt)));
  const now = useWallClockTick(60_000, decide !== undefined, until);
  const action = useServerAction(decideKiChanges);
  const receipts = useReceiptCorrections(approvals, (decide?.pending ?? null) !== null);
  const [invalid, setInvalid] = useState(false);

  async function choose(decision: 'approve' | 'deny'): Promise<void> {
    if (!decide) return;
    const corrections = receipts.corrections();
    const refused = decision === 'approve' && Object.values(corrections).includes('invalid');
    setInvalid(refused);
    if (refused) return;
    decide.onStart(decision);
    const result = await action
      .run({
        organizationId: decide.organizationId,
        threadId: decide.threadId,
        approvalIds: approvals.map((approval) => approval.id),
        decision,
        ...(decision === 'approve' && Object.keys(corrections).length > 0 ? { corrections } : {}),
      })
      .catch((): DecideKiChangesResult => ({ success: false, error: 'load_failed', rows: [] }));
    // A refusal carries the card too: a change that ran before a later one failed shows as run.
    if (result.rows.length > 0) decide.onDecided(result.rows);
    decide.onSettled(
      result.success ? null : describeFailure(result.error, DECISION_FAILURES, DECISION_FAILED),
    );
  }

  return (
    <Card
      role="region"
      aria-label={`Änderung von ${AI_PRODUCT_NAME}`}
      className={cn('gap-3 p-4', decide && 'border-dashed border-info-mid bg-background')}
    >
      {decide && <Marker name="proposal">Vorschlag</Marker>}
      {decide && <p className="text-sm text-muted-foreground">{INTRO[introOf(approvals)]}</p>}
      {/* The composer scrolls the whole proposal, so the decision follows the last field. */}
      <div className="space-y-3">
        {approvals.map((approval) => (
          <KiChange
            key={approval.id}
            approval={approval}
            now={now}
            receipt={decide && receipts.editing(approval)}
          />
        ))}
      </div>
      {decide && (
        <KiDecisionButtons
          pending={decide.pending}
          count={approvals.length}
          onChoose={(choice) => void choose(choice)}
        />
      )}
      <ErrorText>{invalid ? CORRECTION_INVALID : decide?.failure}</ErrorText>
    </Card>
  );
}
