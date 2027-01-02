import { CalendarClock, ReceiptText } from 'lucide-react';

import { ListFilterChips, ListFilterSheet } from '@/components/shared/list-filters';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import { BillingStateToggle } from './maintenance-billing';
import { MaintenanceDueFilter } from './maintenance-due-list';

const DUE_OPTIONS = [
  { value: 'all', label: 'Alle' },
  { value: 'overdue', label: 'Überfällig' },
] as const;

const BILLING_OPTIONS = [
  { value: 'open', label: 'Offen' },
  { value: 'settled', label: 'Erledigt' },
] as const;

/** Buttons beside each other from `md`, the same choice in the phone's sheet, and a chip while it narrows. */
export function dueFilter(
  overdueOnly: boolean,
  overdueCount: number | undefined,
  onChange: (overdueOnly: boolean) => void,
) {
  const filters = [
    {
      label: 'Fälligkeit',
      icon: CalendarClock,
      value: overdueOnly ? 'Überfällig' : 'Alle',
      fields: (id: string) => (
        <Field density="form" label="Fälligkeit" htmlFor={id}>
          <RadioGroup
            stacked
            options={DUE_OPTIONS}
            value={overdueOnly ? 'overdue' : 'all'}
            onChange={(value) => onChange(value === 'overdue')}
          />
        </Field>
      ),
      ...(overdueOnly && { clear: () => onChange(false) }),
    },
  ];
  return {
    filters: (
      <MaintenanceDueFilter overdueOnly={overdueOnly} overdueCount={overdueCount} onChange={onChange} />
    ),
    phoneFilter: <ListFilterSheet filters={filters} />,
    chips: <ListFilterChips filters={filters} />,
  };
}

export function billingFilter(
  settled: boolean,
  openCount: number | undefined,
  onChange: (settled: boolean) => void,
) {
  const filters = [
    {
      label: 'Abrechnungsstand',
      icon: ReceiptText,
      value: settled ? 'Erledigt' : 'Offen',
      fields: (id: string) => (
        <Field density="form" label="Abrechnungsstand" htmlFor={id}>
          <RadioGroup
            stacked
            options={BILLING_OPTIONS}
            value={settled ? 'settled' : 'open'}
            onChange={(value) => onChange(value === 'settled')}
          />
        </Field>
      ),
      // The visits to settle are the fresh view, so they are no filter to remove.
      opensNarrowed: !settled,
      ...(settled && { clear: () => onChange(false) }),
    },
  ];
  return {
    filters: <BillingStateToggle settled={settled} openCount={openCount} onChange={onChange} />,
    phoneFilter: <ListFilterSheet filters={filters} />,
    chips: <ListFilterChips filters={filters} />,
  };
}
