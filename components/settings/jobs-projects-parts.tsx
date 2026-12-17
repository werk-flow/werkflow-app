import type { ReactNode } from 'react';

import { CardContent, CardFooter } from '@/components/ui/card';
import { AUFTRAEGE_TABLE_COLUMNS, type AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';

// The layout of Einstellungen → Aufträge & Projekte, shared by the page and its skeleton.

/** The choice of the job table's columns; `checkboxOf` gives each column's control. */
export function VisibleColumnsBody({
  organizationName,
  checkboxOf,
  children,
  submit,
}: {
  organizationName: string;
  checkboxOf: (columnId: AuftraegeColumnId) => ReactNode;
  /** The field's error. */
  children?: ReactNode;
  submit: ReactNode;
}) {
  return (
    <>
      <CardContent className="space-y-5 pb-8">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Tabellenspalten</legend>
          <p className="text-sm text-muted-foreground wrap-anywhere">
            Diese Auswahl gilt nur für dich innerhalb von {organizationName}.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {AUFTRAEGE_TABLE_COLUMNS.map((column) => (
              <label
                key={column.id}
                className="flex items-start gap-3 rounded-lg border p-3 transition-colors hover:bg-hover"
              >
                {checkboxOf(column.id)}
                <span className="text-sm font-medium leading-none">{column.label}</span>
              </label>
            ))}
          </div>
          {children}
        </fieldset>
      </CardContent>
      <CardFooter className="flex flex-col items-start gap-3 border-t sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          Aktionen, Aufklappen und andere strukturelle Bedienelemente bleiben weiterhin immer sichtbar.
        </p>
        {submit}
      </CardFooter>
    </>
  );
}

/** The maintenance lookahead's field and save button, under the card's heading. */
export function MaintenanceLookaheadBody({ children, submit }: { children: ReactNode; submit: ReactNode }) {
  return (
    <>
      <CardContent className="space-y-3 pb-6">{children}</CardContent>
      <CardFooter className="border-t">{submit}</CardFooter>
    </>
  );
}
