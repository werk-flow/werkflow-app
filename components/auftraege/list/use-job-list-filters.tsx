'use client';

import type { ComponentProps } from 'react';

import type { ListFilters } from '@/components/shared/list-filters';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import { SearchableMultiSelect } from '@/components/ui/searchable-select';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import type { EntryTypeFilter, FilterState } from '@/lib/jobs/unified-list';
import { formatGermanDate, toLocalDateString } from '@/lib/utils';
import type { OrgMemberOption } from '../shared/employee-multi-select';
import { JOB_LIST_FILTERS } from './job-list-frame';

const ANY = 'Alle';
const UNDATED = 'Ohne Termin';
const ENTRY_TYPES: readonly { value: EntryTypeFilter; label: string }[] = [
  { value: 'alle', label: ANY },
  { value: 'jobs', label: 'Nur Aufträge' },
  { value: 'projekte', label: 'Nur Projekte' },
];

type JobListFiltersInput = {
  filters: FilterState;
  onChange: (filters: FilterState) => void;
  members: OrgMemberOption[];
  /** Only the active list can ask for work without a date. */
  offersUndated: boolean;
};

/** One chosen record by its name, several by their number. */
function chosenRecords(ids: string[], options: readonly { value: string; label: string }[]): string | number {
  if (ids.length === 0) return ANY;
  const only = ids.length === 1 && options.find((option) => option.value === ids[0]);
  return only ? only.label : ids.length;
}

function chosenDates({ undated, dateFrom, dateTo }: FilterState): string {
  if (undated) return UNDATED;
  if (!dateFrom && !dateTo) return ANY;
  return `${formatGermanDate(dateFrom, { empty: '…' })} – ${formatGermanDate(dateTo, { empty: '…' })}`;
}

function DateFields({
  id,
  filters,
  onChange,
  offersUndated,
}: Omit<JobListFiltersInput, 'members'> & { id: string }) {
  const bound = (label: string, key: 'dateFrom' | 'dateTo', controlId?: string) => (
    <Field density="form" label={label} {...(controlId && { htmlFor: controlId })}>
      <DatePicker
        size="filter"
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
      {offersUndated && (
        <Button
          type="button"
          variant={filters.undated ? 'selected' : 'outline'}
          aria-pressed={filters.undated}
          onClick={() => onChange({ ...filters, undated: !filters.undated, dateFrom: '', dateTo: '' })}
        >
          {UNDATED}
        </Button>
      )}
    </>
  );
}

/** The filters of one list section, for its desktop row, its phone sheet and its chips. */
export function useJobListFilters({
  filters,
  onChange,
  members,
  offersUndated,
}: JobListFiltersInput): ComponentProps<typeof ListFilters>['filters'] {
  const customers = useJobEntityOptions({ kind: 'clients', purpose: 'filter' }, filters.clientIds);
  const workers = members.map(({ userId, firstName, lastName }) => ({
    value: userId,
    label: `${firstName} ${lastName}`,
  }));
  const { worker, date, customer, type } = JOB_LIST_FILTERS;
  return [
    {
      ...worker,
      value: chosenRecords(filters.employeeIds, workers),
      fields: (id) => (
        <Field density="form" label={worker.label} htmlFor={id}>
          <SearchableMultiSelect
            options={workers}
            selectedIds={filters.employeeIds}
            onSelectionChange={(employeeIds) => onChange({ ...filters, employeeIds })}
            placeholder="Alle Mitarbeiter"
            searchPlaceholder="Mitarbeiter suchen…"
          />
        </Field>
      ),
      ...(filters.employeeIds.length > 0 && { clear: () => onChange({ ...filters, employeeIds: [] }) }),
    },
    {
      ...date,
      value: chosenDates(filters),
      fields: (id) => (
        <DateFields id={id} filters={filters} onChange={onChange} offersUndated={offersUndated} />
      ),
      ...((filters.undated || filters.dateFrom || filters.dateTo) && {
        clear: () => onChange({ ...filters, undated: false, dateFrom: '', dateTo: '' }),
      }),
    },
    {
      ...customer,
      value: chosenRecords(filters.clientIds, customers.options),
      fields: (id) => (
        <Field density="form" label={customer.label} htmlFor={id}>
          <SearchableMultiSelect
            {...customers}
            selectedIds={filters.clientIds}
            onSelectionChange={(clientIds) => onChange({ ...filters, clientIds })}
            placeholder="Alle Kunden"
            searchPlaceholder="Kunde suchen…"
          />
        </Field>
      ),
      ...(filters.clientIds.length > 0 && { clear: () => onChange({ ...filters, clientIds: [] }) }),
    },
    {
      ...type,
      value: ENTRY_TYPES.find((option) => option.value === filters.entryType)?.label ?? ANY,
      fields: (id) => (
        <Field density="form" label={type.label} htmlFor={id}>
          {/* The popover holds two choices in a row, not three: one per line. */}
          <div className="sm:max-w-40">
            <RadioGroup
              options={ENTRY_TYPES}
              value={filters.entryType}
              onChange={(entryType) => onChange({ ...filters, entryType })}
            />
          </div>
        </Field>
      ),
      ...(filters.entryType !== 'alle' && { clear: () => onChange({ ...filters, entryType: 'alle' }) }),
    },
  ];
}
