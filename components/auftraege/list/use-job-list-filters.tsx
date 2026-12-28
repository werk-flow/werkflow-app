'use client';

import { useLayoutEffect, type ComponentProps } from 'react';

import type { ListFilters } from '@/components/shared/list-filters';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import type { FilterState } from '@/lib/jobs/unified-list';
import { focusLateArrival } from '@/lib/ui/focus-on-mount';
import { moduleDownload } from '@/lib/ui/module-download';
import { formatGermanDate } from '@/lib/utils';
import type { OrgMemberOption } from '../shared/employee-multi-select';
import type { JobFilterFieldsProps } from './job-list-filter-fields';
import { JOB_LIST_FILTERS } from './job-list-frame';

const ANY = 'Alle';
const UNDATED = 'Ohne Termin';
const ENTRY_TYPES: JobFilterFieldsProps['entryTypes'] = [
  { value: 'alle', label: ANY },
  { value: 'jobs', label: 'Nur Aufträge' },
  { value: 'projekte', label: 'Nur Projekte' },
];

type JobListFiltersInput = Pick<JobFilterFieldsProps, 'filters' | 'onChange'> & {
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

const fields = moduleDownload(() => import('./job-list-filter-fields'));

/** Match the form label and let the radio choices wrap at their own widths. */
function FieldPlaceholder({ type }: { type?: boolean }) {
  return (
    <div className="grid gap-1.5">
      <Skeleton className="w-20 text-action leading-normal">&nbsp;</Skeleton>
      {type ? (
        <div className="flex flex-wrap gap-x-4.5 gap-y-1 sm:max-w-40">
          {ENTRY_TYPES.map(({ label }) => (
            <Skeleton key={label} className="h-11 pl-7 text-action md:h-9">
              <span className="invisible">{label}</span>
            </Skeleton>
          ))}
        </div>
      ) : (
        <Skeleton className="h-11 md:h-9" />
      )}
    </div>
  );
}

const OPEN_LAYER = '[role="dialog"][data-state="open"]';

/** Hovering another filter can also restart the shared download and remove this button. */
function focusFilterRetry(button: HTMLButtonElement | null) {
  if (!button) return;
  const layer = button.closest<HTMLElement>(OPEN_LAYER);
  if (layer && document.activeElement === layer) button.focus();
  return () => {
    if (document.activeElement === button && layer?.matches(OPEN_LAYER)) layer.focus();
  };
}

function LazyFields({ first, ...props }: JobFilterFieldsProps & { first: boolean }) {
  const { id, kind, undatedLabel } = props;
  const download = fields.useDownload();
  useLayoutEffect(() => {
    if (first && download.status === 'loaded' && document.activeElement?.matches(OPEN_LAYER))
      focusLateArrival(document.getElementById(id));
  }, [download.status, first, id]);

  if (download.status === 'failed') {
    return first ? (
      <SectionError
        title="Filter konnten nicht geladen werden"
        retryRef={focusFilterRetry}
        onRetry={fields.preload}
      />
    ) : null;
  }
  if (download.status !== 'loaded') {
    return (
      <>
        <FieldPlaceholder type={kind === 'type'} />
        {kind === 'date' && <FieldPlaceholder />}
        {kind === 'date' && undatedLabel && <Skeleton className="h-11 md:h-9" />}
      </>
    );
  }
  return <download.module.JobFilterFields {...props} />;
}

/** The filters of one list section, for its desktop row, its phone sheet and its chips. */
export function useJobListFilters({
  filters,
  onChange,
  members,
  offersUndated,
}: JobListFiltersInput): ComponentProps<typeof ListFilters>['filters'] {
  const customers = useJobEntityOptions({ kind: 'clients' }, filters.clientIds);
  const workers = members.map(({ userId, firstName, lastName }) => ({
    value: userId,
    label: `${firstName} ${lastName}`,
  }));
  const common = {
    filters,
    onChange,
    workers,
    customers,
    entryTypes: ENTRY_TYPES,
    undatedLabel: offersUndated ? UNDATED : null,
  };
  const filter = (kind: JobFilterFieldsProps['kind']) => ({
    ...JOB_LIST_FILTERS[kind],
    preload: fields.preload,
    fields: (id: string, first: boolean) => <LazyFields id={id} first={first} kind={kind} {...common} />,
  });
  return [
    {
      ...filter('worker'),
      value: chosenRecords(filters.employeeIds, workers),
      ...(filters.employeeIds.length > 0 && { clear: () => onChange({ ...filters, employeeIds: [] }) }),
    },
    {
      ...filter('date'),
      value: chosenDates(filters),
      ...((filters.undated || filters.dateFrom || filters.dateTo) && {
        clear: () => onChange({ ...filters, undated: false, dateFrom: '', dateTo: '' }),
      }),
    },
    {
      ...filter('customer'),
      value: chosenRecords(filters.clientIds, customers.options),
      ...(filters.clientIds.length > 0 && { clear: () => onChange({ ...filters, clientIds: [] }) }),
    },
    {
      ...filter('type'),
      value: ENTRY_TYPES.find((option) => option.value === filters.entryType)?.label ?? ANY,
      ...(filters.entryType !== 'alle' && { clear: () => onChange({ ...filters, entryType: 'alle' }) }),
    },
  ];
}
