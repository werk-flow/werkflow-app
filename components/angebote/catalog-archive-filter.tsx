import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import type { LeistungListQuery, LeistungListView } from '@/lib/price-catalog/list-page';
import type { CatalogCopy } from './angebote-subpages';
import { ARCHIVE_FILTER } from './catalog-skeleton';

// The three catalogs keep their archived records behind one filter, „Ansicht“.

/** The parameters every catalog's URL has: the search and the view. */
export function catalogUrl({ search, view }: Pick<LeistungListQuery, 'search' | 'view'>) {
  return { q: search, ansicht: view === 'aktiv' ? null : view };
}

export function catalogArchiveFilter({
  views,
  view,
  onChange,
}: {
  views: CatalogCopy['views'];
  view: LeistungListView;
  onChange: (view: LeistungListView) => void;
}) {
  const options = [
    { value: 'aktiv', label: views.aktiv },
    { value: 'archiviert', label: views.archiviert },
  ] satisfies { value: LeistungListView; label: string }[];
  return {
    ...ARCHIVE_FILTER,
    value: views[view],
    fields: (id: string) => (
      <Field label={ARCHIVE_FILTER.label} htmlFor={id}>
        <RadioGroup options={options} value={view} onChange={onChange} stacked />
      </Field>
    ),
    ...(view === 'archiviert' && { clear: () => onChange('aktiv') }),
  };
}
