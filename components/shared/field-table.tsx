'use client';

import type { ReactNode } from 'react';

import { ErrorText } from '@/components/ui/error-text';
import { ListRow } from '@/components/ui/list-row';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { cn } from '@/lib/utils';

// A table of input fields: one header row from the tablet breakpoint, one card per row on phones
// (owner decision 2026-10-03).

/** `row` renders inside the table from the tablet breakpoint, `card` is the phone card. */
export type FieldRowLayout = 'row' | 'card';

export type FieldCell = {
  key: string;
  /** The bare control in the table. In the card a `Field density="form"` labels it and makes it 44 px high. */
  content: ReactNode;
  /** A few characters under a short label: in the card two such fields that follow each other share a line. */
  short?: boolean;
};

/** One row of the table (with an error row below it) or its phone card. */
export function FieldRow({
  layout,
  name,
  form,
  cells,
  error,
}: {
  layout: FieldRowLayout;
  /** What the row's fields are about. */
  name: ReactNode;
  /**
   * The `<form id>` of a row that saves on its own. A table row cannot hold a form, so it sits in the name
   * cell and the controls in `cells` name its id in their `form` attribute.
   */
  form?: ReactNode;
  cells: readonly FieldCell[];
  error: string | null;
}) {
  if (layout === 'card') {
    return (
      <ListRow className="block space-y-3">
        <div className="font-medium wrap-anywhere">{name}</div>
        {form}
        <div className="flex flex-wrap gap-x-3 gap-y-4">
          {cells.map((cell) => (
            // A short field without a short neighbour grows to the whole line. A long word breaks inside its half.
            <div
              key={cell.key}
              className={cn('min-w-0 grow wrap-anywhere', cell.short ? 'basis-2/5' : 'basis-full')}
              style={{ hyphens: 'auto' }}
            >
              {cell.content}
            </div>
          ))}
        </div>
        <ErrorText>{error}</ErrorText>
      </ListRow>
    );
  }
  return (
    <>
      <TableRow>
        <TableCell className="font-medium">
          {name}
          {form}
        </TableCell>
        {cells.map((cell) => (
          <TableCell key={cell.key}>{cell.content}</TableCell>
        ))}
      </TableRow>
      {error && (
        <TableRow>
          <TableCell colSpan={cells.length + 1} className="pt-0">
            <ErrorText>{error}</ErrorText>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

/** The phone cards and the desktop table. `renderRows` returns one `FieldRow` per row in the asked layout. */
export function FieldTable({
  heads,
  renderRows,
}: {
  heads: ReadonlyArray<{ label: string; className?: string }>;
  renderRows: (layout: FieldRowLayout) => ReactNode;
}) {
  return (
    <>
      <div className="space-y-2 md:hidden">{renderRows('card')}</div>
      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              {heads.map((head) => (
                <TableHead key={head.label} className={head.className}>
                  {head.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>{renderRows('row')}</TableBody>
        </Table>
      </div>
    </>
  );
}

/**
 * Focuses the first invalid control the screen shows. `FieldTable` renders
 * the phone cards and the table at once and CSS hides one, so each invalid
 * entry names its control in both layouts, in table order.
 */
export function focusFirstVisibleInvalid(controlIds: readonly string[]): void {
  const shown = controlIds.filter((id) => (document.getElementById(id)?.getClientRects().length ?? 0) > 0);
  focusFirstInvalidField(Object.fromEntries(shown.map((id) => [id, 'invalid'])));
}
