'use client';

import { CalendarDays, Clock, Users } from 'lucide-react';
import type { ComponentProps } from 'react';
import { ListFilterSheet, ListFilterChips } from '@/components/shared/list-filters';
import { Field } from '@/components/ui/field';
import { RefreshButton } from '@/components/ui/refresh-button';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DatePicker } from '@/components/ui/date-picker';
import { TIME_ENTRY_STATUS_LABELS } from '@/lib/time-tracking/types';
import { formatLocalCalendarDay } from '@/lib/utils';
import { formatProfileName, type MemberListEntry } from '@/lib/members/profile-name';
import type { useHistoryFilters } from './entry-history-range';
import { HistoryToolbar } from './entry-history-skeleton';

type HistoryFilter = ComponentProps<typeof ListFilterSheet>['filters'][number];
type Filters = ReturnType<typeof useHistoryFilters> & {
  members: MemberListEntry[];
  onRefresh: () => Promise<void>;
};
const statuses = Object.entries({ all: 'Alle', ...TIME_ENTRY_STATUS_LABELS });

function dateFilter(
  label: string,
  value: Date | undefined,
  set: (date: Date | undefined) => void,
  initial: Date | undefined,
): HistoryFilter {
  return {
    label,
    icon: CalendarDays,
    value: value ? formatLocalCalendarDay(value, 'date') : '–',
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
    { value: 'all', label: 'Alle Mitarbeiter' },
    ...members.map((member) => ({
      value: member.user_id,
      label: formatProfileName(member),
    })),
  ];
  return {
    label: 'Mitarbeiter',
    icon: Users,
    value: options.find((item) => item.value === memberFilter)?.label ?? '–',
    fields: () => (
      <Field label="Mitarbeiter" className="md:flex md:w-64 md:items-center">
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

function statusFilter({ statusFilter, setStatusFilter }: Filters): HistoryFilter {
  return {
    label: 'Status',
    icon: Clock,
    value: statuses.find(([key]) => key === statusFilter)?.[1] ?? '–',
    fields: () => (
      <Field label="Status" className="md:flex md:items-center">
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="md:w-auto">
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
  const filters = [
    dateFilter('Von', dateFrom, setDateFrom, initialFrom),
    dateFilter('Bis', dateTo, setDateTo, initialTo),
    ...(members.length ? [memberFilter(props)] : []),
    statusFilter(props),
  ];
  return (
    <>
      <HistoryToolbar
        phone={<ListFilterSheet filters={filters} />}
        desktop={filters.map(({ label, fields }) => (
          <div key={label}>{fields(label)}</div>
        ))}
        refresh={<RefreshButton onRefresh={onRefresh} label="Einträge aktualisieren" />}
      />
      {filters.some((filter) => filter.clear) && (
        <div className="md:hidden">
          <ListFilterChips filters={filters} />
        </div>
      )}
    </>
  );
}
