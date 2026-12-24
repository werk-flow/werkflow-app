import { RefreshButton } from '@/components/ui/refresh-button';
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
import { ListPreviewPanes } from '@/components/shared/list-preview';
import { ListEndControl } from '@/components/shared/list-rows';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { ListPageToolbar, type ListPageToolbarProps } from '@/components/shared/list-toolbar';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

type Primary = { label: string; docked?: boolean } &
  /** Omit dialog when the results boundary mounts it or PageActionUnavailable on failure. */
  ({ kind: 'create'; dialog?: ReactElement } | { kind: 'action'; onClick: () => void } | { kind: 'loading' });

function ListAction({ primary, phone }: { primary: Primary; phone: boolean }) {
  const words = (
    <>
      <Plus aria-hidden="true" />
      {primary.label}
    </>
  );
  const size = phone && primary.docked ? 'form-submit' : 'default';
  const className = phone ? 'w-full' : '';
  const control =
    primary.kind === 'loading' ? (
      <ButtonSkeleton size={size} className={className}>
        {words}
      </ButtonSkeleton>
    ) : primary.kind === 'action' ? (
      <Button type="button" size={size} className={className} onClick={primary.onClick}>
        {words}
      </Button>
    ) : (
      <PageActionButton size={size} className={className}>
        {words}
      </PageActionButton>
    );
  return phone ? (
    control
  ) : (
    <div
      data-pattern-region="primary"
      className={cn(
        'hidden md:block',
        primary.docked && '-mx-1 -my-1 overflow-hidden p-1 sm:[scrollbar-gutter:stable]',
      )}
    >
      {control}
    </div>
  );
}

/** One create dialog and one visible trigger. On phones the trigger follows the scroll region. */
export function ListPage({
  title,
  nav,
  summary,
  phoneSummary,
  phoneRefresh,
  primary,
  children,
}: {
  title: string;
  nav?: ReactNode;
  /** Null reserves the summary line while the route loads. Omit it on lists without a summary. */
  summary?: ReactNode;
  /** A different count or emphasis on a phone. */
  phoneSummary?: ReactNode;
  /** With a phone filter beside search, refresh shares the summary line. */
  phoneRefresh?: ComponentProps<typeof RefreshButton>;
  primary?: Primary;
  children: ReactNode;
}) {
  const placeholder = <Skeleton className="h-5 w-24" />;
  const body = (
    <PageBody>
      {primary?.kind === 'create' && primary.dialog && (
        <Suspense fallback={<PageActionLoading />}>{primary.dialog}</Suspense>
      )}
      {children}
    </PageBody>
  );
  const frame = (
    <PageShell pattern="list-page">
      <PageHeader
        pattern="list-page"
        title={title}
        nav={nav}
        subtitle={
          (summary !== undefined || phoneSummary !== undefined || phoneRefresh) && (
            <div className="flex min-w-0 items-center justify-between gap-2">
              <div className={phoneSummary !== undefined ? 'hidden md:block' : undefined}>
                <Suspense fallback={placeholder}>{summary === null ? placeholder : summary}</Suspense>
              </div>
              {phoneSummary !== undefined && (
                <div className="text-sm md:hidden">
                  <Suspense fallback={placeholder}>{phoneSummary ?? placeholder}</Suspense>
                </div>
              )}
              {phoneRefresh && (
                <div className="flex h-5 items-center md:hidden">
                  <ListEndControl>
                    {summary === null ? <Skeleton className="size-4" /> : <RefreshButton {...phoneRefresh} />}
                  </ListEndControl>
                </div>
              )}
            </div>
          )
        }
        actions={primary && <ListAction primary={primary} phone={false} />}
      />
      {primary ? (
        <ListWithPhoneAction docked={Boolean(primary.docked)} action={<ListAction primary={primary} phone />}>
          {body}
        </ListWithPhoneAction>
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
  props:
    | { composed: true; children: ReactNode }
    | { children: ReactElement[] }
    | { loading: number; children: ReactElement },
) {
  if ('composed' in props) return <div className="divide-y md:hidden">{props.children}</div>;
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

type ListContentProps<Value extends string> = ListPageToolbarProps<Value> & {
  figures?: ReactElement;
  sections?: ReactNode;
  /** Place the BulkBar spacer after every section and pager. */
  selection?: ReactNode;
  results: RegionState;
  detail?: ReactElement;
  pagination?: ComponentProps<typeof ListPagination> | { loading: true; total: number; pageSize?: number };
};

/** The same ordered slots on either side of the list's Suspense boundary. */
export function ListPageContent<Value extends string>({
  figures,
  sections,
  selection,
  results,
  detail,
  pagination,
  ...toolbar
}: ListContentProps<Value>) {
  // A stale URL must still let the reader return to the last available page.
  const paged =
    pagination &&
    (lastListPage(pagination.total, pagination.pageSize) > 1 ||
      ('page' in pagination && pagination.page > 1));
  return (
    <div className={cn('min-w-0', detail && 'list-split')}>
      <div className={cn('min-w-0', detail && '2xl:pr-7')}>
        {figures && (
          <div data-pattern-region="figures" className="mb-4.5 sm:mb-6">
            {figures}
          </div>
        )}
        <ListPageToolbar {...toolbar} />
        <div data-pattern-region="results">
          <Section state={results} />
          {pagination && paged && (
            <div data-pattern-region="pagination">
              {'loading' in pagination ? (
                <ListPaginationSkeleton paged />
              ) : (
                <ListPagination {...pagination} />
              )}
            </div>
          )}
          {!paged && pagination && 'busy' in pagination && (
            <InlinePending active={Boolean(pagination.busy)} keepSpace label="Liste wird geladen" />
          )}
          {sections}
          {selection}
        </div>
      </div>
      {detail && (
        <aside
          data-pattern-region="detail"
          className="sticky top-0 hidden min-w-0 self-start border-l pl-9 2xl:block"
        >
          {detail}
        </aside>
      )}
    </div>
  );
}

/** A full-width strip followed by a filtered list and its current result. */
export function ListPageSplit({
  tabs,
  filters,
  phoneFilter,
  results,
  detail,
  notes,
}: {
  tabs: ReactElement;
  filters?: ReactNode;
  phoneFilter?: ReactNode;
  results: RegionState;
  detail?: ReactNode;
  notes?: ReactNode;
}) {
  return (
    <>
      <div data-pattern-region="tabs" className="mb-4.5">
        {tabs}
      </div>
      <ListPreviewPanes detail={detail} notes={notes}>
        {phoneFilter && (
          <div
            data-pattern-region="filters"
            className="mb-1 xl:hidden"
            style={{ marginTop: 'calc(var(--spacing) * -1.5)' }}
          >
            {phoneFilter}
          </div>
        )}
        <div data-pattern-region="results">
          {filters && (
            <div className="mb-2 hidden xl:block" style={{ marginTop: 'calc(var(--spacing) * -1)' }}>
              {filters}
            </div>
          )}
          <Section state={results} />
        </div>
      </ListPreviewPanes>
    </>
  );
}
