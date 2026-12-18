import { Plus } from 'lucide-react';
import { Children, Suspense, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { PageActionButton, PageActionProvider, PageActionLoading } from '@/components/shared/page-action';
import { PageHeader } from '@/components/shared/page-header';
import { ListWithPhoneAction } from '@/components/shared/list-selection';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { ListPagination, ListPaginationSkeleton } from '@/components/shared/list-pagination';
import { Section, type RegionState } from '@/components/shared/section';
import { InlinePending } from '@/components/ui/inline-pending';
import { ListRow } from '@/components/ui/list-row';
import { SkeletonList } from '@/components/ui/skeleton-table';
import { lastListPage } from '@/lib/ui/list-pagination';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { PageTabs, type PageTabsProps } from '@/components/ui/page-tabs';
import { SearchInput } from '@/components/ui/search-input';
import { Skeleton } from '@/components/ui/skeleton';
import { RefreshButton } from '@/components/ui/refresh-button';
import { cn } from '@/lib/utils';

type Primary = { label: string } & (
  | { kind: 'create'; dialog: ReactElement }
  | { kind: 'action'; onClick: () => void }
  | { kind: 'loading' }
);

function ListAction({ primary, phone }: { primary: Primary; phone: boolean }) {
  const words = (
    <>
      <Plus aria-hidden="true" />
      {primary.label}
    </>
  );
  const size = phone ? 'h-11 w-full' : '';
  const control =
    primary.kind === 'loading' ? (
      <ButtonSkeleton className={size}>{words}</ButtonSkeleton>
    ) : primary.kind === 'action' ? (
      <Button type="button" className={size} onClick={primary.onClick}>
        {words}
      </Button>
    ) : (
      <PageActionButton className={size}>{words}</PageActionButton>
    );
  return phone ? (
    control
  ) : (
    <div data-pattern-region="primary" className="hidden md:block">
      {control}
    </div>
  );
}

/** One create dialog and one visible trigger. On phones the trigger follows the scroll region. */
export function ListPage({
  title,
  summary,
  primary,
  children,
}: {
  title: string;
  /** Null reserves the summary line while the route loads. Omit it on lists without a summary. */
  summary?: string | Promise<string | null> | null;
  primary?: Primary;
  children: ReactNode;
}) {
  const placeholder = <Skeleton className="h-5 w-24" />;
  const body = (
    <PageBody className="md:px-8 2xl:px-10">
      {primary?.kind === 'create' && <Suspense fallback={<PageActionLoading />}>{primary.dialog}</Suspense>}
      {children}
    </PageBody>
  );
  const frame = (
    <PageShell pattern="list-page">
      <PageHeader
        pattern="list-page"
        title={title}
        subtitle={
          summary !== undefined && <Suspense fallback={placeholder}>{summary ?? placeholder}</Suspense>
        }
        actions={primary && <ListAction primary={primary} phone={false} />}
      />
      {primary ? (
        <ListWithPhoneAction action={<ListAction primary={primary} phone />}>{body}</ListWithPhoneAction>
      ) : (
        body
      )}
    </PageShell>
  );
  return primary?.kind === 'create' ? <PageActionProvider>{frame}</PageActionProvider> : frame;
}

const phoneRows = '-mx-4 md:hidden';

/** One flush link per result. Its placeholder has the same padding, divider and hit area. */
export function ListPageRows(
  props: { children: ReactElement[] } | { loading: number; children: ReactElement },
) {
  if ('loading' in props) {
    return (
      <SkeletonList variant="plain" count={props.loading} interactive className={phoneRows}>
        {props.children}
      </SkeletonList>
    );
  }
  return (
    <div className={cn(phoneRows, 'divide-y')}>
      {Children.map(props.children, (link) => (
        <ListRow variant="plain" interactive asChild>
          {link}
        </ListRow>
      ))}
    </div>
  );
}

type Search = { label: string; placeholder: string; refresh: string } & (
  | { loading: true }
  | { loading?: false; value: string; onChange: (value: string) => void }
);

function ListTools({ search }: { search: Search }) {
  const field = 'h-11 sm:h-9';
  const refresh = 'size-11 sm:size-9';
  return (
    <div data-pattern-region="tools" className="flex min-w-0 items-center gap-2 sm:w-82 sm:max-w-1/2">
      {search.loading ? (
        <>
          <Skeleton className={cn('min-w-0 flex-1', field)} />
          <Skeleton className={refresh} />
        </>
      ) : (
        <>
          <SearchInput
            wrapperClassName="min-w-0 flex-1"
            className={field}
            aria-label={search.label}
            placeholder={search.placeholder}
            value={search.value}
            onValueChange={search.onChange}
          />
          <RefreshButton label={search.refresh} className={refresh} />
        </>
      )}
    </div>
  );
}

type ListContentProps<Value extends string> = {
  figures?: ReactElement;
  tabs?: PageTabsProps<Value> & { panel?: never };
  search?: Search;
  filters?: ReactElement;
  results: RegionState;
  detail?: ReactElement;
  pagination?: ComponentProps<typeof ListPagination> | { loading: true; total: number; pageSize?: number };
};

/** The same ordered slots on either side of the list's Suspense boundary. */
export function ListPageContent<Value extends string>({
  figures,
  tabs,
  search,
  filters,
  results,
  detail,
  pagination,
}: ListContentProps<Value>) {
  // A stale URL must still let the reader return to the last available page.
  const paged =
    pagination &&
    (lastListPage(pagination.total, pagination.pageSize) > 1 ||
      ('page' in pagination && pagination.page > 1));
  return (
    <div className={cn('min-w-0', detail && '2xl:grid 2xl:grid-cols-[minmax(0,1fr)_--spacing(95)]')}>
      <div className={cn('min-w-0', detail && '2xl:pr-7')}>
        {figures && (
          <div data-pattern-region="figures" className="mb-4.5 sm:mb-6">
            {figures}
          </div>
        )}
        {(search || tabs) && (
          <div className="mb-1 flex flex-col gap-2.5 sm:mb-3 sm:flex-row sm:items-end sm:gap-6">
            {search && <ListTools search={search} />}
            {tabs && (
              <div data-pattern-region="tabs" className="min-w-0 sm:order-first sm:flex-1">
                <PageTabs {...tabs} />
              </div>
            )}
          </div>
        )}
        {filters && (
          <div data-pattern-region="filters" className="mb-3.5 flex flex-wrap items-center gap-2.5">
            {filters}
          </div>
        )}
        <div data-pattern-region="results">
          <Section state={results} />
          {pagination && paged && (
            <div data-pattern-region="pagination">
              {'loading' in pagination ? <ListPaginationSkeleton /> : <ListPagination {...pagination} />}
            </div>
          )}
          {!paged && pagination && 'busy' in pagination && (
            <InlinePending active={Boolean(pagination.busy)} keepSpace label="Liste wird geladen" />
          )}
        </div>
      </div>
      {detail && (
        <aside data-pattern-region="detail" className="hidden min-w-0 border-l pl-7 2xl:block">
          {detail}
        </aside>
      )}
    </div>
  );
}
