'use client';

import { Button } from '@/components/ui/button';
import { FormPair } from '@/components/shared/form-pair';
import { Field } from '@/components/ui/field';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { Input } from '@/components/ui/input';
import { SearchableMultiSelect, SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { usePlanningOptions } from '@/hooks/use-planning-options';
import { absencesNotLoadedHint, withAbsenceMarks } from '@/lib/calendar/absence-marks';
import type { PlanningEntryKind } from '@/lib/calendar/planning-entry-draft';
import type { PlanningConflict } from '@/lib/planning/types';
import { PlanningConflicts } from './planning-conflicts';
import { useBoardAbsences } from './board-absences-context';

/** The searchable select props one `usePlanningOptions` picker provides. */
type PlanningOptionsSelect = ReturnType<typeof usePlanningOptions>['select'];

interface PlanningEntryKindFieldsProps {
  entryKind: PlanningEntryKind;
  onEntryKindChange: (entryKind: PlanningEntryKind) => void;
  jobSelect: PlanningOptionsSelect;
  jobId: string;
  jobError: string | undefined;
  onJobIdChange: (jobId: string) => void;
  internalType: string;
  onInternalTypeChange: (internalType: string) => void;
  title: string;
  titleError: string | undefined;
  onTitleChange: (title: string) => void;
}

/** The entry kind toggle with the job picker of a visit or the type and title of an internal entry. */
export function PlanningEntryKindFields({
  entryKind,
  onEntryKindChange,
  jobSelect,
  jobId,
  jobError,
  onJobIdChange,
  internalType,
  onInternalTypeChange,
  title,
  titleError,
  onTitleChange,
}: PlanningEntryKindFieldsProps) {
  return (
    <>
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Art des geplanten Termins">
        <Button
          type="button"
          aria-pressed={entryKind === 'job_visit'}
          variant={entryKind === 'job_visit' ? 'selected' : 'outline'}
          onClick={() => onEntryKindChange('job_visit')}
        >
          Auftragsbesuch
        </Button>
        <Button
          type="button"
          aria-pressed={entryKind === 'internal'}
          variant={entryKind === 'internal' ? 'selected' : 'outline'}
          onClick={() => onEntryKindChange('internal')}
        >
          Interner Termin
        </Button>
      </div>

      {entryKind === 'job_visit' ? (
        <Field
          density="form"
          label="Auftrag"
          htmlFor="planning-job"
          required
          description="Mehrere Besuche bleiben mit demselben Auftrag verbunden."
          error={jobError ?? jobSelect.loadFailure?.message}
        >
          <SearchableSelect
            {...jobSelect}
            value={jobId}
            onChange={onJobIdChange}
            placeholder="Auftrag auswählen"
            searchPlaceholder="Auftrag suchen …"
            emptyMessage="Kein Auftrag gefunden"
          />
        </Field>
      ) : (
        <FormPair>
          <Field density="form" label="Art" htmlFor="planning-internal-type">
            <Select value={internalType} onValueChange={onInternalTypeChange}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="internal_work">Interne Arbeit</SelectItem>
                <SelectItem value="meeting">Besprechung</SelectItem>
                <SelectItem value="training">Schulung</SelectItem>
                <SelectItem value="other">Sonstiges</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field density="form" label="Titel" htmlFor="planning-title" required error={titleError}>
            <Input
              value={title}
              onChange={(event) => onTitleChange(event.target.value)}
              placeholder="z. B. Teamrunde"
            />
          </Field>
        </FormPair>
      )}
    </>
  );
}

interface PlanningEntryAssignmentFieldsProps {
  /** The entry's first day, for the people's absence marks. */
  date: string;
  employeeSelect: PlanningOptionsSelect;
  employeeRecordIds: string[];
  onEmployeeRecordIdsChange: (employeeRecordIds: string[]) => void;
  teamSelect: PlanningOptionsSelect;
  teamIds: string[];
  onTeamIdsChange: (teamIds: string[]) => void;
  onConflictsChange: (conflicts: PlanningConflict[]) => void;
}

/** The employee and team pickers; a changed assignment clears the shown planning warnings. */
export function PlanningEntryAssignmentFields({
  date,
  employeeSelect,
  employeeRecordIds,
  onEmployeeRecordIdsChange,
  teamSelect,
  teamIds,
  onTeamIdsChange,
  onConflictsChange,
}: PlanningEntryAssignmentFieldsProps) {
  const absences = useBoardAbsences();
  return (
    <FormPair>
      <Field
        density="form"
        label="Mitarbeiter"
        htmlFor="planning-employees"
        error={employeeSelect.loadFailure?.message}
        description={absencesNotLoadedHint(absences, date)}
      >
        <SearchableMultiSelect
          {...employeeSelect}
          options={withAbsenceMarks(employeeSelect.options, absences, date)}
          selectedIds={employeeRecordIds}
          onSelectionChange={(ids) => {
            onEmployeeRecordIdsChange(ids);
            onConflictsChange([]);
          }}
          placeholder="Mitarbeiter zuweisen"
          selectedLabel={(count) => (count === 1 ? '1 Mitarbeiter' : `${count} Mitarbeiter`)}
          searchPlaceholder="Mitarbeiter suchen …"
          emptyMessage="Kein Mitarbeiter gefunden"
        />
      </Field>

      <Field density="form" label="Teams" htmlFor="planning-teams" error={teamSelect.loadFailure?.message}>
        <SearchableMultiSelect
          {...teamSelect}
          selectedIds={teamIds}
          onSelectionChange={(ids) => {
            onTeamIdsChange(ids);
            onConflictsChange([]);
          }}
          placeholder="Teams zuweisen"
          searchPlaceholder="Team suchen …"
          emptyMessage="Kein Team gefunden"
        />
      </Field>
    </FormPair>
  );
}

interface PlanningEntryInternalDetailsProps {
  location: string;
  onLocationChange: (location: string) => void;
  description: string;
  onDescriptionChange: (description: string) => void;
}

/** Optional place and description of an internal entry, folded away by default. */
export function PlanningEntryInternalDetails({
  location,
  onLocationChange,
  description,
  onDescriptionChange,
}: PlanningEntryInternalDetailsProps) {
  return (
    <FormDisclosure className="text-sm">
      <FormPair>
        <Field density="form" label="Ort" htmlFor="planning-location">
          <Input value={location} onChange={(event) => onLocationChange(event.target.value)} />
        </Field>
        <Field density="form" label="Beschreibung" htmlFor="planning-description">
          <Textarea value={description} onChange={(event) => onDescriptionChange(event.target.value)} />
        </Field>
      </FormPair>
    </FormDisclosure>
  );
}

interface PlanningEntryConflictWarningProps {
  conflicts: PlanningConflict[];
  overrideReason: string;
  overrideError: string | undefined;
  onOverrideReasonChange: (overrideReason: string) => void;
}

/** The planning warnings of the last check and the reason a deliberate exception needs. */
export function PlanningEntryConflictWarning({
  conflicts,
  overrideReason,
  overrideError,
  onOverrideReasonChange,
}: PlanningEntryConflictWarningProps) {
  return (
    <div data-planning-warning className="space-y-4" role="status">
      <div>
        <p className="font-medium">Planungshinweise prüfen</p>
        <p className="text-xs text-muted-foreground">
          Die Hinweise blockieren berechtigte Ausnahmen nicht. Eine bewusste Abweichung benötigt einen Grund.
        </p>
      </div>
      <PlanningConflicts conflicts={conflicts} />
      <Field
        density="form"
        label="Begründung der Abweichung"
        htmlFor="planning-override"
        required
        description="Mindestens 8 Zeichen."
        error={overrideError}
      >
        <Textarea
          value={overrideReason}
          onChange={(event) => onOverrideReasonChange(event.target.value)}
          placeholder="Warum ist diese Planung trotzdem sinnvoll?"
        />
      </Field>
    </div>
  );
}
