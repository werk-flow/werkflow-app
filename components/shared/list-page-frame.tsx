import Link from 'next/link';
import { RefreshButton } from '@/components/ui/refresh-button';
import { Children, Suspense, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import type { AreaNav } from '@/components/shared/area-nav';
import { PageActionButton, PageActionProvider, PageActionLoading } from '@/components/shared/page-action';
import { PageHeader, type PageBreadcrumb } from '@/components/shared/page-header';
import { ListWithPhoneAction } from '@/components/shared/list-selection';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Section, type RegionState } from '@/components/shared/section';
import { ListRow } from '@/components/ui/list-row';
import { SkeletonList } from '@/components/ui/skeleton-table';
import { Button } from '@/components/ui/button';
import { ListEndControl } from '@/components/shared/list-result-frame';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { ListPageToolbar, type ListPageToolbarProps } from '@/components/shared/list-toolbar';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

type Primary = { label: string; docked?: boolean } &
  /** Omit dialog when the results boundary mounts it or PageActionUnavailable on failure. */
  (| { kind: 'create'; dialog?: ReactElement }
    /** Pending while the click still waits, for example for its dialog's module. */
    | { kind: 'action'; onClick: () => void; pending?: boolean }
    /** Several things to create: the list puts its menu around the trigger, or returns null where nothing is created. */
    | { kind: 'menu'; disabled: boolean; menu: (trigger: ReactElement) => ReactElement | null }
    | { kind: 'loading' }
    /** Creates on a page of its own; it opens in a new tab as every link does. */
    | { kind: 'link'; href: string }
  );

function ListAction({ primary, phone, icon }: { primary: Primary; phone: boolean; icon: ReactElement }) {
  const words = (
    <>
      {icon}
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
      <Button
        type="button"
        size={size}
        className={className}
        pending={primary.pending ?? false}
        onClick={primary.onClick}
      >
        {words}
      </Button>
    ) : primary.kind === 'menu' ? (
      (primary.menu(
        <Button type="button" size={size} className={className} disabled={primary.disabled}>
          {words}
        </Button>,
      ) ??
      // Where nothing is created, the header keeps the button's height; the phone's bar hides itself.
      (phone ? null : <div className="h-9" />))
    ) : primary.kind === 'link' ? (
      <Button asChild size={size} className={className}>
        <Link href={primary.href}>{words}</Link>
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

/** The controls at the end of the phone's summary line. */
function PhoneSummaryEnd({
  refresh,
  loading,
  menu,
}: {
  refresh: ComponentProps<typeof RefreshButton> | undefined;
  loading: boolean;
  menu: ReactElement | null | undefined;
}) {
  return (
    <div className="flex h-5 items-center md:hidden">
      <ListEndControl>
        {refresh && (loading ? <Skeleton className="size-4" /> : <RefreshButton {...refresh} />)}
        {menu}
      </ListEndControl>
    </div>
  );
}

interface ListPageFrameProps {
  icon: ReactElement;
  /** The list this one belongs to: its path above the title. */
  back?: PageBreadcrumb;
  title: ReactNode;
  /** A short header action that keeps its place beside the phone title. */
  compactAction?: ReactNode;
  /** The area above the title, for a list outside the app shell. */
  eyebrow?: string;
  /** The area's one `AreaNav`. The page passes it, so a list outside an area does not load it. */
  nav?: ReactElement<ComponentProps<typeof AreaNav>>;
  /** Null reserves the summary line while the route loads. Omit it on lists without a summary. */
  summary?: ReactNode;
  /** A different count or emphasis on a phone. */
  phoneSummary?: ReactNode;
  /** With a phone filter beside search, refresh shares the summary line. */
  phoneRefresh?: ComponentProps<typeof RefreshButton>;
  /** The list's rare actions as one icon button: beside the primary, on a phone at the end of the summary line. */
  menu?: ReactElement | null;
  /** Null while the list offers no action: the rows keep their place and their scroll position. */
  primary?: Primary | null;
  /** Keep area links mounted across lists, including those without a create action. */
  createScope?: string;
  children: ReactNode;
}

/** One create dialog and one visible trigger. On phones the trigger follows the scroll region. */
export function ListPageFrame({
  icon,
  compactAction,
  back,
  title,
  eyebrow,
  nav,
  summary,
  phoneSummary,
  phoneRefresh,
  menu,
  primary,
  createScope,
  children,
}: ListPageFrameProps) {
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
        {...(!compactAction && { pattern: 'list-page' as const })}
        title={title}
        {...(back && { breadcrumbs: [back] })}
        {...(eyebrow && { eyebrow })}
        nav={nav}
        subtitle={
          (summary !== undefined || phoneSummary !== undefined || phoneRefresh || menu) && (
            <div className="flex min-w-0 items-center justify-between gap-2">
              <div className={phoneSummary !== undefined ? 'hidden md:block' : undefined}>
                <Suspense fallback={placeholder}>{summary === null ? placeholder : summary}</Suspense>
              </div>
              {phoneSummary !== undefined && (
                <div className="text-sm md:hidden">
                  <Suspense fallback={placeholder}>{phoneSummary ?? placeholder}</Suspense>
                </div>
              )}
              {(phoneRefresh || menu) && (
                <PhoneSummaryEnd refresh={phoneRefresh} loading={summary === null} menu={menu} />
              )}
            </div>
          )
        }
        actions={
          compactAction ||
          ((menu || primary) && (
            <>
              {menu}
              {primary && <ListAction icon={icon} primary={primary} phone={false} />}
            </>
          ))
        }
      />
      {primary !== undefined ? (
        <ListWithPhoneAction
          docked={Boolean(primary?.docked)}
          action={primary && <ListAction icon={icon} primary={primary} phone />}
        >
          {body}
        </ListWithPhoneAction>
      ) : (
        body
      )}
    </PageShell>
  );
  return primary?.kind === 'create' || createScope !== undefined ? (
    <PageActionProvider createScope={createScope}>{frame}</PageActionProvider>
  ) : (
    frame
  );
}

/** Before the organization has access, even the page title stays hidden. */
export function UnreleasedPageSkeleton() {
  return (
    <PageShell>
      <PageBody>
        <Skeleton className="h-64 w-full" />
      </PageBody>
    </PageShell>
  );
}

/** Import this frame in route skeletons so switching organizations skips the live action and pager icons. */
export function ListPageSkeleton({
  primary,
  ...props
}: Omit<ComponentProps<typeof ListPageFrame>, 'primary' | 'icon'> & {
  primary?: Pick<Primary, 'label' | 'docked'> | Extract<Primary, { kind: 'menu' }> | undefined;
}) {
  // Button padding depends on a direct SVG child, even while the contents are invisible.
  return (
    <ListPageFrame
      {...props}
      icon={<svg aria-hidden="true" />}
      {...(primary && { primary: { kind: 'loading', ...primary } })}
    />
  );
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

/** A titled part of the results. A null count is not read yet. */
export type ListGroup = { title: string; count: number | null; note: string; state: RegionState };

type ListContentProps<Value extends string> = ListPageToolbarProps<Value> & {
  figures?: ReactElement;
  sections?: ReactNode;
  /** Place the BulkBar spacer after every section and pager. */
  selection?: ReactNode;
  /** One region of rows, or groups the reader needs to see together. */
  results: RegionState | readonly ListGroup[];
  /** Remounts only the results. A key around the frame would take the focus from its tabs and search. */
  resetKey?: string;
  detail?: ReactElement;
  pagination?: ReactNode;
};

/** The same ordered slots on either side of the list's Suspense boundary. */
export function ListContentFrame<Value extends string>({
  figures,
  sections,
  selection,
  results,
  resetKey,
  detail,
  pagination,
  ...toolbar
}: ListContentProps<Value>) {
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
          {'kind' in results ? (
            <Section key={resetKey} state={results} />
          ) : (
            results.map((group) => (
              <div key={group.title} className="not-first:mt-7.5">
                <Section {...group} />
              </div>
            ))
          )}
          {pagination}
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
