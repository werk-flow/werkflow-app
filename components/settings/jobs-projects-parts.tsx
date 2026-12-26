import type { ReactNode, Ref } from 'react';

import { SettingsCheckboxRow } from '@/components/settings/settings-checkbox-row';
import { SETTINGS_CARDS } from '@/components/settings/settings-card-texts';
import { Field, useFieldContext } from '@/components/ui/field';
import { AUFTRAEGE_TABLE_COLUMNS, type AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';

// Einstellungen → Aufträge & Projekte: what the page and its loading screen share.

export const COLUMNS_GROUP = { id: 'spalten', ...SETTINGS_CARDS.jobColumns } as const;
export const LOOKAHEAD_GROUP = { id: 'wartungen', ...SETTINGS_CARDS.maintenanceLookahead } as const;
export const COLUMNS_SUBMIT = { label: 'Ansicht speichern' } as const;
export const LOOKAHEAD_SUBMIT = { label: 'Wartungsvorlauf speichern' } as const;

type CheckboxOf = (columnId: AuftraegeColumnId) => ReactNode;

/** The choice of the job table's columns; `checkboxOf` gives each column's control. */
export function VisibleColumnsField({
  organizationName,
  error,
  ...choices
}: {
  organizationName: string;
  error?: string | undefined;
  checkboxOf: CheckboxOf;
  /** Takes the focus when a save without a column is refused. */
  groupRef?: Ref<HTMLDivElement>;
}) {
  return (
    <Field
      density="form"
      label="Tabellenspalten"
      error={error}
      description={
        <span className="wrap-anywhere">
          Diese Auswahl gilt nur für dich innerhalb von {organizationName}. Aktionen, Aufklappen und andere
          strukturelle Bedienelemente bleiben weiterhin immer sichtbar.
        </span>
      }
    >
      <ColumnChoices {...choices} />
    </Field>
  );
}

function ColumnChoices({ checkboxOf, groupRef }: { checkboxOf: CheckboxOf; groupRef?: Ref<HTMLDivElement> }) {
  const field = useFieldContext();
  return (
    <div
      ref={groupRef}
      id={field?.controlId}
      role="group"
      tabIndex={-1}
      aria-labelledby={field?.labelId}
      aria-describedby={field?.describedBy}
      className="grid grid-cols-1 rounded-md focus-control sm:gap-x-6 md:grid-cols-2"
    >
      {AUFTRAEGE_TABLE_COLUMNS.map((column) => (
        <SettingsCheckboxRow key={column.id} label={column.label} checkbox={checkboxOf(column.id)} />
      ))}
    </div>
  );
}
