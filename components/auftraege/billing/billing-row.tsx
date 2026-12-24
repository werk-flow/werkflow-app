import type { ReactNode } from 'react';

import { ListRow } from '@/components/ui/list-row';

/**
 * As many fields side by side as the row has room for, four at most: one on a
 * phone, two beside the facts. The row's own width decides, not the screen's.
 */
const FIELD_COLUMNS = 'repeat(auto-fill, minmax(min(100%, max(240px, calc((100% - 73px) / 4))), 1fr))';

/** The fields of a row's decision. */
export function BillingRowFields({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-4 sm:gap-x-6" style={{ gridTemplateColumns: FIELD_COLUMNS }}>
      {children}
    </div>
  );
}

/**
 * One flat row of the billing step: what it bills, its state at the right end,
 * its figures, and below them the notes and fields of its decision. Compose
 * in a divide-y list.
 */
export function BillingStepRow({
  label,
  name,
  status,
  figures,
  loading = false,
  children,
}: {
  label?: string;
  name: ReactNode;
  status: ReactNode;
  figures: ReactNode;
  loading?: boolean;
  children?: ReactNode;
}) {
  return (
    <ListRow
      variant="result"
      role="group"
      aria-label={label}
      skeleton={loading}
      className="space-y-3 text-sm"
    >
      <div className="space-y-1">
        {/* A long state moves below the name where a phone leaves the name too little room. */}
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <div className="min-w-48 flex-1 font-semibold wrap-anywhere">{name}</div>
          <div className="shrink-0">{status}</div>
        </div>
        <div className="text-action text-muted-foreground">{figures}</div>
      </div>
      {children}
    </ListRow>
  );
}

/** Figures in one muted line. It breaks between two of them, never inside an amount and its unit. */
export function BillingFigures({ figures }: { figures: readonly string[] }) {
  return figures.map((figure, index) => (
    <span key={index}>
      <span className="inline-block">{index < figures.length - 1 ? `${figure} ·` : figure}</span>{' '}
    </span>
  ));
}

/**
 * The frame of a billing step: its sections, the answer of the last save, and
 * below a line the step's sum beside its button. The loading page draws the
 * same frame.
 */
export function BillingStepFrame({
  children,
  feedback,
  sum,
  submit,
}: {
  children: ReactNode;
  feedback?: ReactNode;
  sum: ReactNode;
  submit: ReactNode;
}) {
  return (
    <>
      <div data-pattern-region="fields" className="grid" style={{ rowGap: 'calc(var(--spacing) * 7)' }}>
        {children}
      </div>
      {feedback && (
        <div data-pattern-region="feedback" className="mt-4">
          {feedback}
        </div>
      )}
      <div
        data-pattern-region="actions"
        className="mt-7 flex flex-col gap-3 border-t pt-4 md:flex-row md:items-center md:justify-between"
      >
        <div className="text-sm">{sum}</div>
        {submit}
      </div>
    </>
  );
}
