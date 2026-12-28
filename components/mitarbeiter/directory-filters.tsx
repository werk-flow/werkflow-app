import { useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import { CAPABILITY_KINDS, getCapabilityKindLabel } from '@/lib/qualifications/types';
import { DIRECTORY_FILTERS, directoryTab, type DirectoryTab } from './directory-frame';
import { INVITE_STATUS_LABELS } from './invitations-table';
import { PRESENCE_LABELS } from './status-badge';

const FILTERS = {
  members: {
    ...DIRECTORY_FILTERS.members,
    labels: {
      working: PRESENCE_LABELS.working,
      on_break: PRESENCE_LABELS.on_break,
      clocked_out: PRESENCE_LABELS.clocked_out,
    },
  },
  invitations: { ...DIRECTORY_FILTERS.invitations, labels: INVITE_STATUS_LABELS },
  qualifications: {
    ...DIRECTORY_FILTERS.qualifications,
    labels: Object.fromEntries(CAPABILITY_KINDS.map((kind) => [kind, getCapabilityKindLabel(kind)])),
  },
};
const EMPTY = { search: '', value: '' };

export function useDirectoryFilters() {
  const tab = directoryTab(useSearchParams().getAll('tab'));
  const [queries, setQueries] = useState<Partial<Record<DirectoryTab, typeof EMPTY>>>({});
  const query = queries[tab] ?? EMPTY;
  // The phone action wraps the list on two tabs. Crossing that boundary remounts the strip.
  const restoreTab = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const main = restoreTab.current;
    restoreTab.current = null;
    if (!main || document.activeElement !== document.body) return;
    const selected = main.querySelector<HTMLElement>(
      '[role="tablist"][aria-label="Mitarbeiter"] [aria-selected="true"]',
    );
    if (selected?.dataset.value === tab) selected.focus({ preventScroll: true });
  }, [tab]);
  function changeTab(next: DirectoryTab) {
    // One press asks twice, on pointer down and on focus. Only the second finds the tab focused, and
    // by then the address holds the new tab while Next still renders the old one.
    restoreTab.current = document.activeElement?.closest('[role="tab"]')?.closest('main') ?? null;
    const url = new URL(window.location.href);
    if (next === directoryTab(url.searchParams.getAll('tab'))) return;
    url.searchParams.set('tab', next);
    window.history.pushState(null, '', url);
  }
  function open(next: DirectoryTab, value = '') {
    setQueries({ ...queries, [next]: { search: '', value } });
    changeTab(next);
  }
  const onChange = (value: string) => setQueries({ ...queries, [tab]: { ...query, value } });
  const filter = tab === 'teams' ? null : FILTERS[tab];
  const options = [
    { value: '', label: 'Alle' },
    ...Object.entries(filter?.labels ?? {}).map(([value, label]) => ({ value, label })),
  ];
  const filters = filter
    ? [
        {
          ...filter,
          value: options.find((item) => item.value === query.value)?.label ?? 'Alle',
          fields: (id: string) => (
            <Field label={filter.label} htmlFor={id}>
              <RadioGroup options={options} value={query.value} onChange={onChange} />
            </Field>
          ),
          ...(query.value && { clear: () => onChange('') }),
        },
      ]
    : [];
  const text = query.search.trim().toLocaleLowerCase('de');
  return {
    tab,
    changeTab,
    open,
    query,
    search: {
      value: query.search,
      onChange: (search: string) => setQueries({ ...queries, [tab]: { ...query, search } }),
    },
    matches: (name: string, other?: string | null) =>
      [name, other].some((part) => part?.toLocaleLowerCase('de').includes(text)),
    miss:
      text || query.value ? (
        <EmptyState
          title="Keine Treffer gefunden"
          reason="Zu deiner Suche oder deinem Filter passt kein Eintrag."
          onReset={() => open(tab)}
        />
      ) : null,
    tools: filter
      ? {
          phoneFilter: <ListFilterSheet filters={filters} />,
          filters: <ListFilters filters={filters} />,
          chips: <ListFilterChips filters={filters} />,
        }
      : {},
  };
}
export type DirectoryFilters = ReturnType<typeof useDirectoryFilters>;
