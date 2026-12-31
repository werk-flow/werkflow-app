import type { ComponentProps, ReactElement, ReactNode } from 'react';

import { ListFigures } from '@/components/shared/list-figures';
import { ListContentFrame } from '@/components/shared/list-page-frame';
import type { MaintenanceWorkspace } from '@/lib/maintenance/types';
import type { MAINTENANCE_PAGE_PARAMS } from '@/lib/maintenance/workspace-page';

// What the Wartung page shares with its loading page. The organization switch loads this file without
// the page's dialogs.

export type MaintenanceList = keyof typeof MAINTENANCE_PAGE_PARAMS;
export type MaintenanceTab = MaintenanceList | 'billing';

const TABS: { value: MaintenanceTab; label: string }[] = [
  { value: 'due', label: 'Fälligkeiten' },
  { value: 'plans', label: 'Pläne' },
  { value: 'coverages', label: 'Verträge' },
  { value: 'billing', label: 'Abrechnung' },
];

type Figures = ComponentProps<typeof ListFigures>['items'];
type Frame = ComponentProps<typeof ListContentFrame<MaintenanceTab>>;

/** The page's figures, search and tabs around its results. Without `controls` they are still loading. */
export function MaintenanceContentFrame({
  controls,
  figures,
  filter,
  results,
  pagination,
  detail,
}: {
  controls?: {
    search: { value: string; onChange: (search: string) => void };
    tabs: {
      value: MaintenanceTab;
      onChange: (tab: MaintenanceTab) => void;
      counts: Partial<Record<MaintenanceTab, number>>;
    };
  };
  figures: Figures;
  /** Null: this tab has nothing to filter. */
  filter: Pick<Frame, 'filters' | 'phoneFilter' | 'chips'> | null;
  results: Frame['results'];
  pagination?: ReactNode;
  detail: ReactElement | null | undefined;
}) {
  return (
    <ListContentFrame<MaintenanceTab>
      {...(figures.length > 0 && { figures: <ListFigures loading={!controls} items={figures} /> })}
      search={{
        label: 'Wartung durchsuchen',
        placeholder: 'Plan, Kunde, Einsatzort, Auftrag oder Anlage suchen…',
        ...(controls?.search ?? { loading: true }),
      }}
      tabs={{
        label: 'Wartungsbereiche',
        items: TABS,
        ...(controls?.tabs ?? { loading: true, reserveCountGap: true }),
      }}
      {...filter}
      // The pressed button above the rows already names the filter from `md`.
      chips={filter?.chips && <div className="md:hidden">{filter.chips}</div>}
      results={results}
      pagination={pagination}
      {...(detail && { detail })}
    />
  );
}

/**
 * What waits on this page, each figure the way to its list. Undefined is still loading, and null failed:
 * a figure without its number leaves instead of showing a zero.
 */
export function maintenanceFigures({
  totals,
  openCount,
  onOpen = () => undefined,
}: {
  totals: MaintenanceWorkspace['totals'] | null | undefined;
  openCount: number | null | undefined;
  onOpen?: (tab: MaintenanceTab) => void;
}): Figures {
  const action = (tab: MaintenanceTab) => ({ label: 'Anzeigen', onClick: () => onOpen(tab) });
  const overdue = totals?.due.overdue;
  return [
    ...(totals === null
      ? []
      : [
          ...(totals?.due.hasAny === false
            ? []
            : [
                {
                  label: 'Überfällig',
                  value: overdue,
                  ...(overdue && { family: 'problem' as const }),
                  action: action('due'),
                },
              ]),
          { label: 'Pläne', value: totals?.plans.total, action: action('plans') },
          { label: 'Verträge', value: totals?.coverages.total, action: action('coverages') },
        ]),
    ...(openCount === null
      ? []
      : [{ label: 'Abrechnung, offen', value: openCount, action: action('billing') }]),
  ];
}
