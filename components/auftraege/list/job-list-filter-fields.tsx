import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import { SearchableMultiSelect } from '@/components/ui/searchable-select';
import type { JobEntityOptionsState } from '@/hooks/use-job-entity-options';
import type { JobEntityOption } from '@/lib/jobs/option-types';
import type { EntryTypeFilter, FilterState } from '@/lib/jobs/unified-list';
import { toLocalDateString } from '@/lib/utils';
import { JOB_LIST_FILTERS } from './job-list-frame';

export type JobFilterFieldsProps = {
  kind: keyof typeof JOB_LIST_FILTERS;
  workers: JobEntityOption[];
  customers: JobEntityOptionsState;
  entryTypes: readonly { value: EntryTypeFilter; label: string }[];
  undatedLabel: string | null;
  id: string;
  filters: FilterState;
  onChange: (filters: FilterState) => void;
};

function DateFields({
  id,
  filters,
  onChange,
  undatedLabel,
}: Pick<JobFilterFieldsProps, 'id' | 'filters' | 'onChange' | 'undatedLabel'>) {
  const bound = (label: string, key: 'dateFrom' | 'dateTo', controlId?: string) => (
    <Field density="form" label={label} {...(controlId && { htmlFor: controlId })}>
      <DatePicker
        size="list-filter"
        value={filters[key] ? new Date(`${filters[key]}T00:00:00`) : undefined}
        onChange={(date) =>
          onChange({ ...filters, undated: false, [key]: date ? toLocalDateString(date) : '' })
        }
      />
    </Field>
  );
  return (
    <>
      {bound('Datum von', 'dateFrom', id)}
      {bound('Datum bis', 'dateTo')}
      {undatedLabel && (
        <Button
          type="button"
          variant={filters.undated ? 'selected' : 'outline'}
          aria-pressed={filters.undated}
          onClick={() => onChange({ ...filters, undated: !filters.undated, dateFrom: '', dateTo: '' })}
        >
          {undatedLabel}
        </Button>
      )}
    </>
  );
}

export function JobFilterFields(props: JobFilterFieldsProps) {
  const { kind, id, filters, onChange, workers, customers, entryTypes } = props;
  if (kind === 'date') return <DateFields {...props} />;

  return (
    <Field density="form" label={JOB_LIST_FILTERS[kind].label} htmlFor={id}>
      {kind === 'worker' && (
        <SearchableMultiSelect
          options={workers}
          selectedIds={filters.employeeIds}
          onSelectionChange={(employeeIds) => onChange({ ...filters, employeeIds })}
          placeholder="Alle Mitarbeiter"
          searchPlaceholder="Mitarbeiter suchen…"
        />
      )}
      {kind === 'customer' && (
        <SearchableMultiSelect
          {...customers}
          selectedIds={filters.clientIds}
          onSelectionChange={(clientIds) => onChange({ ...filters, clientIds })}
          placeholder="Alle Kunden"
          searchPlaceholder="Kunde suchen…"
        />
      )}
      {kind === 'type' && (
        <div className="sm:max-w-40">
          <RadioGroup
            options={entryTypes}
            value={filters.entryType}
            onChange={(entryType) => onChange({ ...filters, entryType })}
          />
        </div>
      )}
    </Field>
  );
}
