'use client';

import type { ReactElement } from 'react';

import { FormPair } from '@/components/shared/form-body';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  MAINTENANCE_NEXT_ACTIONS,
  MAINTENANCE_NEXT_ACTION_LABELS,
  type MaintenanceCatalogs,
} from '@/lib/maintenance/types';
import { parseIsoLocalDate, toLocalDateString } from '@/lib/utils';
import type { MaintenanceDueActionController } from './use-maintenance-due-action';

type DueActionFieldsProps = { controller: MaintenanceDueActionController };

/** Null: the catalog read failed, and the owner field shows the failure. */
export type NextActionOwners = MaintenanceCatalogs['followUpOwners'] | null;

/** The owner of a next step; a failed catalog read shows in its place with its retry. */
function NextActionOwnerField({
  controller,
  owners,
}: DueActionFieldsProps & { owners: NextActionOwners }): ReactElement {
  return (
    <Field
      density="form"
      label="Zuständig"
      htmlFor="due-next-action-owner"
      required
      description="Findet den Schritt in den Aufgaben."
      error={controller.fieldErrors.nextActionOwnerId}
    >
      {owners ? (
        <SearchableSelect
          value={controller.nextActionOwnerId}
          onChange={controller.setNextActionOwnerId}
          options={owners.map((owner) => ({ value: owner.userId, label: owner.name }))}
          placeholder="Person wählen"
          searchPlaceholder="Person suchen…"
          emptyMessage="Keine Person gefunden"
        />
      ) : (
        <RegionLoadError title="Die zuständigen Personen konnten nicht geladen werden" />
      )}
    </Field>
  );
}

function NextActionSelect({ controller }: DueActionFieldsProps): ReactElement {
  const { nextAction, fieldErrors } = controller;
  return (
    <Field
      density="form"
      label="Nächster Schritt"
      htmlFor="due-next-action"
      required
      error={fieldErrors.nextAction}
    >
      <Select
        value={nextAction ?? ''}
        onValueChange={(value) => {
          const action = MAINTENANCE_NEXT_ACTIONS.find((candidate) => candidate === value);
          if (action) controller.setNextAction(action);
        }}
      >
        <SelectTrigger>
          <SelectValue placeholder="Schritt wählen" />
        </SelectTrigger>
        <SelectContent>
          {MAINTENANCE_NEXT_ACTIONS.map((value) => (
            <SelectItem key={value} value={value}>
              {MAINTENANCE_NEXT_ACTION_LABELS[value]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/**
 * The open Mängel of a partial or unresolved visit and what follows: an owned
 * next step with a target date, which lands in the owner's Aufgaben, or Keine
 * with a reason.
 */
export function DueNextActionFields({
  controller,
  owners,
}: DueActionFieldsProps & { owners: NextActionOwners }): ReactElement {
  const { nextAction, fieldErrors } = controller;
  return (
    <>
      <Field
        density="form"
        label="Offene Mängel"
        htmlFor="due-defects"
        required
        description="Ein Mangel pro Zeile, höchstens 10."
        error={fieldErrors.defects}
      >
        <Textarea
          value={controller.defectsText}
          onChange={(event) => controller.setDefectsText(event.target.value)}
        />
      </Field>
      <NextActionSelect controller={controller} />
      {nextAction !== null && nextAction !== 'none' && (
        <FormPair>
          <Field
            density="form"
            label="Zieldatum"
            htmlFor="due-next-action-date"
            required
            description={nextAction === 'return_visit' ? 'Vor der nächsten regulären Fälligkeit.' : undefined}
            error={fieldErrors.nextActionTargetDate}
          >
            <DatePicker
              ariaLabel="Zieldatum"
              value={parseIsoLocalDate(controller.nextActionTargetDate)}
              onChange={(value) => controller.setNextActionTargetDate(value ? toLocalDateString(value) : '')}
            />
          </Field>
          <NextActionOwnerField controller={controller} owners={owners} />
        </FormPair>
      )}
      {nextAction === 'none' && (
        <Field
          density="form"
          label="Warum folgt nichts?"
          htmlFor="due-next-action-note"
          required
          error={fieldErrors.nextActionNote}
        >
          <Textarea
            maxLength={1000}
            value={controller.nextActionNote}
            onChange={(event) => controller.setNextActionNote(event.target.value)}
          />
        </Field>
      )}
    </>
  );
}
