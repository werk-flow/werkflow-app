import type { DialogInventoryEntry } from './dialog-inventory';
export const TIME_ACCOUNT_DIALOG_INVENTORY = {
  'components/zeiterfassung/time-period-prepare-form.tsx#TimePeriodPrepareForm|Monat vorbereiten oder neu berechnen':
    {
      audits: [{ route: '/zeiterfassung/perioden', role: 'admin', opener: 'time.period-prepare' }],
    },
  'components/zeiterfassung/time-account-opening-corrections.tsx#OpeningDateDialog|Eröffnungsdatum korrigieren':
    {
      audits: [{ route: '/zeiterfassung/einstellungen', role: 'admin', opener: 'time.account-opening-date' }],
    },
  'components/zeiterfassung/time-account-settings-forms.tsx#TimeAccountAdjustmentDialog|Zeitkonto korrigieren':
    {
      audits: [{ route: '/zeiterfassung/einstellungen', role: 'admin', opener: 'time.account-adjustment' }],
    },
  'components/zeiterfassung/time-account-settings-sections.tsx#EmployeeRuleDialog|Regel ändern': {
    audits: [{ route: '/zeiterfassung/einstellungen', role: 'admin', opener: 'time.employee-rule' }],
  },
} as const satisfies Readonly<Record<string, DialogInventoryEntry>>;
