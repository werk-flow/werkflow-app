import type { ReactNode } from 'react';

import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
import { Input, type InputProps } from '@/components/ui/input';
import { ListRow } from '@/components/ui/list-row';
import { getInventoryUnitLabel } from '@/lib/inventory/types';
import { cn } from '@/lib/utils';

/** An article and the quantity typed for it: above its field on a phone, beside it from the tablet on. */
export function QuantityRow({
  id,
  name,
  detail,
  label,
  error,
  unit,
  saving,
  children,
  ...input
}: {
  id: string;
  name: string;
  detail: ReactNode;
  /** The field's name, which carries the article's. */
  label: string;
  error: string | null | undefined;
  unit: string;
  /** Whether the row saves by itself right now; left out where the whole form saves at once. */
  saving?: boolean;
  /** A step for this row alone, under its field. */
  children?: ReactNode;
} & Omit<InputProps, 'id' | 'children'>) {
  return (
    <ListRow
      asChild
      variant="record"
      className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4"
    >
      <li>
        <div className="min-w-0 text-sm wrap-anywhere sm:flex-1">
          <p className="font-semibold">{name}</p>
          <p className="text-xs text-muted-foreground">{detail}</p>
        </div>
        <div className={cn('w-full', saving === undefined ? 'sm:w-48' : 'sm:w-60')}>
          {/* The hidden label stays short: a long article name in it would reach past the page's edge. */}
          <Field density="form" label="Menge" htmlFor={id} error={error} hideLabel>
            <div className="flex items-center gap-2">
              <Input
                id={id}
                aria-label={label}
                inputMode="decimal"
                className="text-right tabular-nums"
                {...input}
              />
              {/* Short units take the same room, so the quantities stand under each other. */}
              <span className="shrink-0 text-sm text-muted-foreground" style={{ minWidth: 48 }}>
                {getInventoryUnitLabel(unit)}
              </span>
              {saving !== undefined && <InlinePending active={saving} keepSpace />}
            </div>
          </Field>
          {children}
        </div>
      </li>
    </ListRow>
  );
}
