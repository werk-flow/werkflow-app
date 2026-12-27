'use client';

import type { ComponentProps, ReactElement } from 'react';

import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';

import { Field } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_LABELS,
  type DocumentLibraryCategoryFilter,
  type DocumentLibraryLinkFilter,
} from '@/lib/documents/types';
import { CATEGORY_FILTER, LINK_FILTER, type DocumentLibraryTools } from './document-library-frame';
import { documentViewLinks } from './document-library-view-switch';
import type { DocumentLibrary } from './use-document-library';

type Option<Value extends string> = { value: Value; label: string };

const CATEGORY_OPTIONS: readonly Option<DocumentLibraryCategoryFilter>[] = [
  { value: 'all', label: 'Alle Kategorien' },
  ...DOCUMENT_CATEGORIES.map((category) => ({ value: category, label: DOCUMENT_CATEGORY_LABELS[category] })),
];

const LINK_OPTIONS: readonly Option<DocumentLibraryLinkFilter>[] = [
  { value: 'all', label: 'Alle Verknüpfungen' },
  { value: 'jobs', label: 'Aufträge' },
  { value: 'projects', label: 'Projekte' },
  { value: 'clients', label: 'Kunden' },
  { value: 'employees', label: 'Mitarbeiter' },
  { value: 'unlinked', label: 'Nicht verknüpft' },
];

type FilterChoice<Value extends string> = {
  label: string;
  options: readonly Option<Value>[];
  content: ReactElement;
  value: Value;
  onChange: (value: Value) => void;
};

function optionItem({ value, label }: Option<string>): ReactElement {
  return (
    <SelectItem key={value} value={value}>
      {label}
    </SelectItem>
  );
}

function FilterSelect<Value extends string>({
  label,
  options,
  content,
  value,
  onChange,
  available,
  note,
}: FilterChoice<Value> & { available: boolean; note: boolean }): ReactElement {
  return (
    <>
      <Field label={label}>
        <Select
          value={value}
          onValueChange={(next) => {
            const option = options.find((candidate) => candidate.value === next);
            if (option) onChange(option.value);
          }}
          disabled={!available}
        >
          <SelectTrigger aria-label={`${label} filtern`}>
            <SelectValue />
          </SelectTrigger>
          {content}
        </Select>
      </Field>
      {note && !available && (
        <p className="text-xs text-muted-foreground">
          Kategorie- und Verknüpfungsfilter sind in „Alle Dateien“ verfügbar.
        </p>
      )}
    </>
  );
}

function filterOf<Value extends string>(
  base: typeof CATEGORY_FILTER,
  choice: Omit<FilterChoice<Value>, 'label'> & { none: Value; available: boolean; note: boolean },
): ComponentProps<typeof ListFilters>['filters'][number] {
  const { options, content, value, onChange, none, available, note } = choice;
  const chosen = value === none ? undefined : options.find((option) => option.value === value);
  return {
    ...base,
    fields: () => (
      <FilterSelect
        label={base.label}
        options={options}
        content={content}
        value={value}
        onChange={onChange}
        available={available}
        note={note}
      />
    ),
    ...(chosen && { value: chosen.label, clear: () => onChange(none) }),
  };
}

/** The views, the search and the filters of the library, wired to its navigation. */
export function documentLibraryTools({
  navigation,
  category,
  linkFilter,
}: Pick<DocumentLibrary, 'navigation'> & {
  category: DocumentLibraryCategoryFilter;
  linkFilter: DocumentLibraryLinkFilter;
}): DocumentLibraryTools {
  const { searchQuery, setSearchQuery, updateSearch, visibleView } = navigation;
  const available = visibleView === 'all';
  // Each desktop filter opens alone and says where it applies. The phone's sheet shows both and says it once.
  const filters = (sheet: boolean) => [
    filterOf(CATEGORY_FILTER, {
      options: CATEGORY_OPTIONS,
      content: <SelectContent>{CATEGORY_OPTIONS.map(optionItem)}</SelectContent>,
      value: category,
      onChange: (nextCategory) => updateSearch({ nextCategory }),
      none: 'all',
      available,
      note: !sheet,
    }),
    filterOf(LINK_FILTER, {
      options: LINK_OPTIONS,
      content: <SelectContent>{LINK_OPTIONS.map(optionItem)}</SelectContent>,
      value: linkFilter,
      onChange: (nextLinkFilter) => updateSearch({ nextLinkFilter }),
      none: 'all',
      available,
      note: true,
    }),
  ];
  const desktop = filters(false);
  return {
    links: documentViewLinks({ navigation, category, linkFilter }),
    search: {
      value: searchQuery,
      onChange: (value) => {
        setSearchQuery(value);
        // Clearing the field shows the whole library again without a second step.
        if (!value) updateSearch({ nextSearchQuery: '' });
      },
      onSubmit: () => updateSearch(),
    },
    filters: <ListFilters filters={desktop} />,
    phoneFilter: <ListFilterSheet filters={filters(true)} />,
    chips: <ListFilterChips filters={desktop} />,
  };
}
