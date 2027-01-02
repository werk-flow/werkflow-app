'use client';

import type { ReactNode } from 'react';

import { SectionTitle } from '@/components/shared/section-title';
import { InlinePending } from '@/components/ui/inline-pending';
import { ListRow } from '@/components/ui/list-row';

/** The person's own entries of one absence, under the panel that starts a new one. */
export function OwnAbsenceList({
  title,
  toggle,
  children,
}: {
  title: string;
  toggle?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mt-4">
      <div className="flex items-center justify-between gap-1">
        <SectionTitle fact>{title}</SectionTitle>
        {toggle}
      </div>
      <ul className="divide-y">{children}</ul>
    </div>
  );
}

/** One entry: its days and its state, then what it is, with its steps at the right end. */
export function OwnAbsenceRow({
  range,
  status,
  pending,
  notes,
  actions,
  children,
}: {
  range: string;
  /** Its `StatusPill`. */
  status: ReactNode;
  pending: boolean;
  /** Why somebody else decided against it, each on a line of its own. */
  notes?: readonly string[];
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <ListRow variant="record" asChild>
      <li className="flex min-h-13 flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span className="flex min-w-0 items-center gap-2 text-sm font-semibold tabular-nums">
            {range}
            <InlinePending active={pending} />
          </span>
          {status}
        </div>
        <div
          className="min-w-0 flex-1 text-xs text-muted-foreground wrap-anywhere"
          style={{ flexBasis: 'calc(var(--spacing) * 36)' }}
        >
          <p>{children}</p>
          {notes?.map((note) => (
            <p key={note} className="mt-1">
              {note}
            </p>
          ))}
        </div>
        {actions && <div className="ml-auto flex flex-wrap justify-end gap-2">{actions}</div>}
      </li>
    </ListRow>
  );
}
