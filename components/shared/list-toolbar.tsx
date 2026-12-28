import { LinkTabs, type LinkTabsProps } from '@/components/shared/area-nav';
import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { PageTabs, type PageTabsProps } from '@/components/ui/page-tabs';
import { SearchInput } from '@/components/ui/search-input';
import { Skeleton } from '@/components/ui/skeleton';
import { RefreshButton } from '@/components/ui/refresh-button';
import type { ComponentProps, ReactElement, ReactNode } from 'react';

import { cn } from '@/lib/utils';

const COUNT = 'flex min-h-5 flex-wrap items-center gap-2 text-sm text-muted-foreground';

/**
 * The block above a searchable list: its filters, its search with the refresh, and the count line.
 * The list and its skeleton fill the same slots, so a new arrangement here moves both. One filter
 * stands beside the search from `sm`, two need the width of `lg`.
 */
export function ListToolbar({
  filters,
  search,
  count,
  children,
}: {
  filters: readonly ReactElement[];
  search: ReactNode;
  count: ReactNode;
  /** A notice below the count line. */
  children?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-col gap-3">
      <div
        className={cn(
          'flex flex-col gap-3',
          filters.length > 1
            ? 'lg:flex-row lg:items-center lg:justify-between'
            : 'sm:flex-row sm:items-center sm:justify-between',
        )}
      >
        <div className="flex flex-col gap-3 sm:flex-row">{filters}</div>
        <div className="flex min-w-0 items-center gap-2 sm:flex-1 sm:justify-end">{search}</div>
      </div>
      <div className={COUNT}>{count}</div>
      {children}
    </div>
  );
}

type Search = {
  label: string;
  placeholder: string;
  refresh?: string;
} & (
  | { loading: true }
  | (Pick<ComponentProps<typeof SearchInput>, 'pending'> & {
      loading?: false;
      value: string;
      onChange: (value: string) => void;
      /** The list searches on Enter instead of while the person types. */
      onSubmit?: () => void;
      onRefresh?: () => Promise<unknown>;
    })
);

export type ListPageToolbarProps<Value extends string> = {
  /** Views with an address of their own are links. */
  tabs?: (PageTabsProps<Value> & { panel?: never }) | LinkTabsProps;
  jump?: ReactNode;
  search?: Search;
  phoneFilter?: ReactNode;
  filters?: ReactNode;
  /**
   * The toolbar of a further section below the page's own list: its filters keep a full row without tabs,
   * and it marks no page region, because a list page has one of each.
   */
  secondary?: boolean;
  chips?: ReactNode;
  count?: ReactNode;
  notice?: ReactNode;
  /** Only for a list without a search; `search.refresh` owns it beside one. */
  refresh?: { label: string; loading?: boolean };
};

// When refresh always sits beside search, both controls share the original half-row limit.
function hasInlineRefresh(search: Search | undefined, phoneFilter: ReactNode) {
  return Boolean(search?.refresh && !phoneFilter);
}

function SearchTools({ search, phoneFilter }: { search: Search; phoneFilter: boolean }) {
  const field = 'h-11 sm:h-9';
  const wrapper = cn('min-w-0 flex-1', !hasInlineRefresh(search, phoneFilter) && 'sm:w-70 sm:flex-none');
  if (search.loading)
    return (
      <>
        <Skeleton className={cn(wrapper, field)} />
        {search.refresh && (
          <div className={phoneFilter ? 'hidden md:block' : undefined}>
            <IconButtonSkeleton />
          </div>
        )}
      </>
    );
  const { label, placeholder, onChange, onSubmit, value, refresh, onRefresh, pending } = search;
  const input = (
    <SearchInput
      pending={Boolean(pending)}
      wrapperClassName={onSubmit ? '' : wrapper}
      className={field}
      aria-label={label}
      placeholder={placeholder}
      value={value}
      onValueChange={onChange}
    />
  );
  return (
    <>
      {onSubmit ? (
        <form
          className={wrapper}
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          {input}
        </form>
      ) : (
        input
      )}
      {refresh && (
        <div className={phoneFilter ? 'hidden md:block' : undefined}>
          <RefreshButton label={refresh} {...(onRefresh && { onRefresh })} />
        </div>
      )}
    </>
  );
}

// Without a phone button the filters keep a row of their own below `md`, 4 px under the search and 12 px
// from `sm`: the margin takes the difference to the row's gap.
const FILTERS_UNDER_SEARCH = 'flex w-full -mt-1.5 sm:-mt-3 md:mt-0 md:w-auto';

function toolbarRowClassName({
  besideSearch,
  stacked,
  linksAndJump,
  phoneFilter,
}: {
  besideSearch: boolean;
  stacked: boolean;
  linksAndJump: boolean;
  phoneFilter: ReactNode;
}) {
  return cn(
    besideSearch && 'md:gap-2',
    'mb-1 flex flex-col sm:mb-3 sm:flex-wrap sm:items-end sm:gap-6',
    stacked ? 'xl:flex-row' : 'sm:flex-row',
    phoneFilter ? 'list-tools gap-1' : 'gap-2.5',
    besideSearch && !phoneFilter && 'mb-3.5 sm:mb-3.5 md:mb-3',
    linksAndJump && 'xl:gap-y-3',
  );
}

function ListViews<Value extends string>({
  tabs,
  jump,
  stacked,
}: {
  tabs: ListPageToolbarProps<Value>['tabs'];
  jump: ReactNode;
  stacked: boolean;
}) {
  return (
    <div
      data-pattern-region="tabs"
      className={cn(
        'flex min-w-0 items-end sm:order-first sm:flex-1',
        stacked && 'w-full',
        // The search takes its own line before it squeezes the views beside the control.
        tabs && 'links' in tabs && jump && 'xl:basis-96',
      )}
    >
      {tabs && (
        <div className="min-w-0 flex-auto">
          {'links' in tabs ? <LinkTabs {...tabs} /> : <PageTabs {...tabs} />}
        </div>
      )}
      {jump}
    </div>
  );
}

/**
 * The jump opens a separate section and stays out of the filter strip's arrow-key order. It stands at the
 * end of the row; one that grows (`grow-999`) follows the last tab and draws the rest of the strip's line.
 */
export function ListPageToolbar<Value extends string>({
  tabs,
  jump,
  search,
  phoneFilter,
  filters,
  secondary,
  chips,
  count,
  notice,
  refresh,
}: ListPageToolbarProps<Value>) {
  // Tabs fill the search row, so only a list without them has room for its filters there.
  const besideSearch = Boolean(filters && search && !tabs && !secondary);
  const region = (name: 'tools' | 'filters') => (secondary ? undefined : name);
  const ownRefresh = search ? undefined : refresh;
  // With the sidebar at tablet width, a search and the jump can leave less than one tab.
  // Reserve the same row for the loading strip, before the jump and counts are known.
  const stacked = Boolean(tabs && search);
  return (
    <>
      {(search || tabs || phoneFilter || jump || ownRefresh) && (
        <div
          className={toolbarRowClassName({
            besideSearch,
            stacked,
            linksAndJump: Boolean(tabs && 'links' in tabs && jump),
            phoneFilter,
          })}
        >
          {(search || phoneFilter || ownRefresh) && (
            <div
              data-pattern-region={region('tools')}
              className={cn(
                'min-w-0 items-center gap-2',
                search || ownRefresh ? 'flex' : 'flex md:hidden',
                hasInlineRefresh(search, phoneFilter) && 'sm:w-82 sm:max-w-1/2',
              )}
            >
              {search && <SearchTools search={search} phoneFilter={Boolean(phoneFilter)} />}
              {phoneFilter && <div className="md:hidden">{phoneFilter}</div>}
              {ownRefresh && (
                <div className="ml-auto">
                  {ownRefresh.loading ? <IconButtonSkeleton /> : <RefreshButton label={ownRefresh.label} />}
                </div>
              )}
            </div>
          )}
          {(tabs || jump) && <ListViews tabs={tabs} jump={jump} stacked={stacked} />}
          {besideSearch && (
            <div
              data-pattern-region={region('filters')}
              className={cn(
                'min-w-0 flex-wrap items-center gap-2.5',
                phoneFilter ? 'hidden md:flex' : FILTERS_UNDER_SEARCH,
              )}
            >
              {filters}
            </div>
          )}
        </div>
      )}
      {filters && !besideSearch && (
        <div
          data-pattern-region={region('filters')}
          className={cn('mb-3.5 flex-wrap items-center gap-2.5', phoneFilter ? 'hidden md:flex' : 'flex')}
        >
          {filters}
        </div>
      )}
      {chips}
      {count != null && <div className={COUNT}>{count}</div>}
      {notice}
    </>
  );
}
