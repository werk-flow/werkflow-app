'use client';

import { AlertTriangle } from 'lucide-react';

import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { AiReceiptLine, AiReceiptUnit } from '@/lib/ai/thread-types';
import { type ReceiptLineInput, receiptQuantity } from '@/lib/ui/ki-goods-receipt';

// A goods receipt WerkFlow KI proposed (werk-flow/werkflow-planning#544): each line as the
// order records it, with the quantity and unit the person may correct before confirming,
// and every doubt in words, such as a quantity the PDF prints otherwise. Plain text only.

function LineMarks({ marks }: { marks: readonly string[] }): React.JSX.Element | null {
  // Hidden while empty: the line raises no doubt.
  if (marks.length === 0) return null;
  return (
    <ul className="space-y-0.5">
      {marks.map((mark) => (
        <li key={mark} className="flex gap-1.5 text-xs text-warning-text">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span className="break-words">{mark}</span>
        </li>
      ))}
    </ul>
  );
}

/** A waiting line's quantity and, where the order names a unit of its own, its unit. */
function LineInputs({
  line,
  input,
  onChange,
  disabled,
}: {
  line: AiReceiptLine;
  input: ReceiptLineInput;
  onChange: (input: ReceiptLineInput) => void;
  disabled: boolean;
}): React.JSX.Element {
  const id = `ki-receipt-${line.orderLineId}`;
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field label={`Menge von ${line.label}`} htmlFor={id} hideLabel className="w-28">
        <Input
          id={id}
          inputMode="decimal"
          disabled={disabled}
          value={input.quantity}
          onChange={(event) => onChange({ ...input, quantity: event.target.value })}
        />
      </Field>
      {line.orderUnit ? (
        <Select
          value={input.unit}
          disabled={disabled}
          onValueChange={(unit) => onChange({ ...input, unit: unit === 'bestellt' ? 'bestellt' : 'basis' })}
        >
          <SelectTrigger className="w-40" aria-label={`Einheit von ${line.label}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="bestellt">{line.orderUnit.label}</SelectItem>
            <SelectItem value="basis">{line.baseUnit}</SelectItem>
          </SelectContent>
        </Select>
      ) : (
        <span className="pb-2 text-muted-foreground">{line.baseUnit}</span>
      )}
    </div>
  );
}

/** The receipt's lines: editable while the card waits, as proposed once it is decided. */
export function KiGoodsReceiptLines({
  lines,
  notes,
  inputs,
  onChange,
  disabled = false,
}: {
  lines: readonly AiReceiptLine[];
  notes: readonly string[];
  /** Absent for a decided card. */
  inputs?: Readonly<Record<string, ReceiptLineInput>>;
  onChange?: (orderLineId: string, input: ReceiptLineInput) => void;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <div className="space-y-2">
      <ul className="divide-y rounded-md border" aria-label="Positionen">
        {lines.map((line) => {
          const input = inputs?.[line.orderLineId];
          const unitLabel = (unit: AiReceiptUnit) =>
            unit === 'bestellt' && line.orderUnit ? line.orderUnit.label : line.baseUnit;
          return (
            <li key={line.orderLineId} className="space-y-1.5 p-2 text-sm">
              <p className="font-medium break-words">{line.label}</p>
              {input && onChange ? (
                <LineInputs
                  line={line}
                  input={input}
                  disabled={disabled}
                  onChange={(changed) => onChange(line.orderLineId, changed)}
                />
              ) : (
                <p>
                  {receiptQuantity(line.quantity)} {unitLabel(line.unit)}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                Noch offen: {receiptQuantity(line.open)} {line.baseUnit}
                {line.orderUnit &&
                  ` · 1 ${line.orderUnit.label} = ${receiptQuantity(line.orderUnit.factor)} ${line.baseUnit}`}
              </p>
              <LineMarks marks={line.marks} />
            </li>
          );
        })}
      </ul>
      {notes.map((note) => (
        <p key={note} className="text-xs text-muted-foreground break-words">
          {note}
        </p>
      ))}
    </div>
  );
}
