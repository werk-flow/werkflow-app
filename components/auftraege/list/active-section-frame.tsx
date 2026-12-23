import type { ReactNode } from 'react';

import { UNIFIED_STATUS_LABELS } from '@/lib/jobs/unified-list';
import type { AuftraegeActiveStatusFilter } from './auftraege-list-filters';

// What the Aufträge list and its skeleton both render around the entries. A module of its own: the
// app shell's org-switch overlay draws the skeleton on every page. The two layouts are plain
// functions: a component each would render again with every change of the list around them.

export const ACTIVE_FILTER_OPTIONS: readonly { value: AuftraegeActiveStatusFilter; label: string }[] = [
  { value: 'alle', label: 'Alle' },
  { value: 'not_started', label: UNIFIED_STATUS_LABELS.not_started },
  { value: 'in_progress', label: UNIFIED_STATUS_LABELS.in_progress },
  { value: 'interrupted', label: UNIFIED_STATUS_LABELS.interrupted },
];

/** The box of one status filter, without its corners; its label and count decide the width. */
export const STATUS_PILL_CLASS = 'inline-flex items-center gap-1.5 border px-3 py-1 text-xs font-medium';

/** The active section: title and refresh, status filters, search and filter, then the entries. */
export function activeSectionFrame({
  titleId,
  title,
  refresh,
  statusFilters,
  filterBar,
  entries,
}: {
  /** Names the section by its title; the skeleton is no region yet. */
  titleId?: string;
  title: ReactNode;
  refresh: ReactNode;
  statusFilters: ReactNode;
  filterBar: ReactNode;
  entries: ReactNode;
}) {
  return (
    <section aria-labelledby={titleId}>
      <div className="mb-3 flex items-center justify-between gap-2">
        {title}
        {refresh}
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5">{statusFilters}</div>
      {filterBar}
      <div className="mt-3">{entries}</div>
    </section>
  );
}

/** The search with the filter button beside it. */
export function filterBarRow({ search, toggle }: { search: ReactNode; toggle: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1">{search}</div>
      {toggle}
    </div>
  );
}
