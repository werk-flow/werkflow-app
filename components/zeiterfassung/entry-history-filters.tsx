'use client';

import { CalendarDays } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { ListFilterSheet, ListFilterChips, ListFilters } from '@/components/shared/list-filters';
import { Field } from '@/components/ui/field';
import { RefreshButton } from '@/components/ui/refresh-button';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DatePicker } from '@/components/ui/date-picker';
import { TIME_ENTRY_STATUS_LABELS } from '@/lib/time-tracking/types';
import { formatLocalCalendarDay } from '@/lib/utils';
import { formatProfileName, type MemberListEntry } from '@/lib/members/profile-name';
import type { useHistoryFilters } from './entry-history-range';
import { FROM_DATE, HistoryToolbar, TO_DATE, MEMBER_FILTER, STATUS_FILTER } from './entry-history-skeleton';

type HistoryFilter = ComponentProps<typeof ListFilterSheet>['filters'][number];
type Filters = ReturnType<typeof useHistoryFilters> & {
  members: MemberListEntry[];
  onRefresh: () => Promise<void>;
};
const statuses = [['all', STATUS_FILTER.value], ...Object.entries(TIME_ENTRY_STATUS_LABELS)] as const;

function dateFilter(
  label: string,
  value: Date | undefined,
  set: (date: Date | undefined) => void,
  initial: Date | undefined,
): HistoryFilter & { desktop: ReactNode } {
  return {
    label,
    icon: CalendarDays,
    value: value ? formatLocalCalendarDay(value, 'date') : '–',
    desktop: (
      <Field key={label} label={label} hideLabel>
        <DatePicker size="inline-filter" value={value} onChange={set} placeholder="–" ariaLabel={label} />
      </Field>
    ),
    fields: () => (
      <Field label={label} className="min-w-48 whitespace-nowrap md:flex md:items-center">
        <DatePicker size="list-filter" value={value} onChange={set} placeholder={label} ariaLabel={label} />
      </Field>
    ),
    ...(value?.getTime() !== initial?.getTime() && { clear: () => set(initial) }),
  };
}

function memberFilter({ members, memberFilter, setMemberFilter }: Filters): HistoryFilter {
  const options = [
    { value: 'all', label: MEMBER_FILTER.value },
    ...members.map((member) => ({
      value: member.user_id,
      label: formatProfileName(member),
    })),
  ];
  return {
    ...MEMBER_FILTER,
    value: options.find((item) => item.value === memberFilter)?.label ?? '–',
    fields: () => (
      <Field label={MEMBER_FILTER.label}>
        <SearchableSelect
          ariaLabel="Nach Mitarbeiter filtern"
          options={options}
          value={memberFilter}
          onChange={setMemberFilter}
          searchPlaceholder="Mitarbeiter suchen …"
          emptyMessage="Kein Mitarbeiter gefunden"
        />
      </Field>
    ),
    ...(memberFilter !== 'all' && { clear: () => setMemberFilter('all') }),
  };
}

function historyStatusFilter({ statusFilter, setStatusFilter }: Filters): HistoryFilter {
  return {
    ...STATUS_FILTER,
    value: statuses.find(([key]) => key === statusFilter)?.[1] ?? '–',
    fields: () => (
      <Field label={STATUS_FILTER.label}>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {statuses.map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    ),
    ...(statusFilter !== 'all' && { clear: () => setStatusFilter('all') }),
  };
}

export function EntryHistoryFilters(props: Filters) {
  const { dateFrom, setDateFrom, dateTo, setDateTo, members, initialFrom, initialTo, onRefresh } = props;
  const dates = [
    dateFilter(FROM_DATE, dateFrom, setDateFrom, initialFrom),
    dateFilter(TO_DATE, dateTo, setDateTo, initialTo),
  ];
  const choices = [...(members.length ? [memberFilter(props)] : []), historyStatusFilter(props)];
  const filters = [...dates, ...choices];
  return (
    <>
      <HistoryToolbar
        phone={<ListFilterSheet filters={filters} inlineIcon />}
        desktop={
          <>
            {dates.map(({ desktop }) => desktop)}
            <ListFilters filters={choices} />
          </>
        }
        refresh={
          !props.rangeProblem && <RefreshButton onRefresh={onRefresh} label="Einträge aktualisieren" />
        }
      />
      {filters.some((filter) => filter.clear) && (
        <div className="md:hidden">
          <ListFilterChips filters={filters} />
        </div>
      )}
    </>
  );
}
