'use client';

import { FormPair } from '@/components/shared/form-pair';
import { Field, type FieldProps } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import type { PurchaseOrderTarget } from '@/lib/inventory/order-schemas';

// What an order or a shop basket is for: a job, a project or a Lager. „Bestellung
// anlegen“ and „Im Shop bestellen“ on „Bestellungen“ both ask it this way.

type TargetKind = PurchaseOrderTarget['kind'];
type Location = { id: string; name: string; isActive: boolean };

export const TARGET_KINDS: Record<TargetKind, string> = {
  job: 'Auftrag',
  project: 'Projekt',
  location: 'Lager',
};

/** The sentence a submit without a chosen target shows. */
export const TARGET_REQUIRED: Record<TargetKind, string> = {
  job: 'Wähle den Auftrag.',
  project: 'Wähle das Projekt.',
  location: 'Wähle das Lager.',
};

/** The kind of target and the target itself; the target's control has the id `${idPrefix}-target`. */
export function OrderTargetFields({
  density,
  idPrefix,
  label,
  kind,
  onKindChange,
  targetId,
  onTargetChange,
  locations,
  disabled,
  error,
}: Pick<FieldProps, 'density'> & {
  idPrefix: string;
  label: string;
  kind: TargetKind;
  onKindChange: (kind: TargetKind) => void;
  targetId: string;
  onTargetChange: (id: string) => void;
  locations: readonly Location[];
  disabled: boolean;
  error: string | undefined;
}) {
  const kindField = (
    <Field {...(density && { density })} label={label} htmlFor={`${idPrefix}-target-kind`}>
      <Select
        disabled={disabled}
        value={kind}
        onValueChange={(next) => {
          if (next === 'job' || next === 'project' || next === 'location') onKindChange(next);
        }}
      >
        <SelectTrigger id={`${idPrefix}-target-kind`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="job">{TARGET_KINDS.job}</SelectItem>
          <SelectItem value="project">{TARGET_KINDS.project}</SelectItem>
          <SelectItem value="location">{TARGET_KINDS.location}</SelectItem>
        </SelectContent>
      </Select>
    </Field>
  );
  const targetField = (
    <Field
      {...(density && { density })}
      label={TARGET_KINDS[kind]}
      htmlFor={`${idPrefix}-target`}
      required
      error={error}
    >
      <TargetPicker
        id={`${idPrefix}-target`}
        kind={kind}
        value={targetId}
        onChange={onTargetChange}
        locations={locations}
        disabled={disabled}
      />
    </Field>
  );
  return density === 'form' ? (
    <FormPair>
      {kindField}
      {targetField}
    </FormPair>
  ) : (
    <div className="grid gap-4 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
      {kindField}
      {targetField}
    </div>
  );
}

function TargetPicker({
  id,
  kind,
  value,
  onChange,
  locations,
  disabled,
}: {
  id: string;
  kind: TargetKind;
  value: string;
  onChange: (id: string) => void;
  locations: readonly Location[];
  disabled: boolean;
}) {
  const work = useJobEntityOptions(
    kind === 'project' ? { kind: 'projects' } : { kind: 'jobs', purpose: 'order-work' },
    value ? [value] : [],
  );
  if (kind === 'location')
    return (
      <SearchableSelect
        id={id}
        disabled={disabled}
        value={value}
        onChange={onChange}
        options={locations
          .filter((location) => location.isActive)
          .map((location) => ({ value: location.id, label: location.name }))}
        placeholder="Lager wählen"
        searchPlaceholder="Lager suchen …"
        emptyMessage="Kein Lager gefunden"
      />
    );
  return (
    <SearchableSelect
      id={id}
      disabled={disabled}
      value={value}
      onChange={onChange}
      options={work.options}
      onSearchChange={work.onSearchChange}
      loading={work.loading}
      loadFailure={work.loadFailure}
      onLoadMore={work.onLoadMore}
      placeholder={kind === 'project' ? 'Projekt wählen' : 'Auftrag wählen'}
      searchPlaceholder="Nummer oder Titel …"
      emptyMessage={kind === 'project' ? 'Kein Projekt gefunden' : 'Kein Auftrag gefunden'}
    />
  );
}
