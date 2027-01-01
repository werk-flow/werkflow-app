import Link from 'next/link';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { PAGE_TITLE_CLASS } from '@/components/shared/page-title';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';

export interface PageBreadcrumb {
  label: string;
  href?: string;
}

interface PageHeaderProps {
  pattern?: 'list-page' | 'chat-page' | 'record-page' | 'form';
  title: ReactNode;
  /** Area name above the title on subpages ("Zeiterfassung" over "Zeitkonto"). */
  eyebrow?: string;
  subtitle?: ReactNode;
  badges?: ReactNode;
  actions?: ReactNode;
  /** A named icon button that replaces the desktop action beside the phone title. */
  phoneAction?: ReactNode;
  /** Route-level subnavigation (`AreaNav`); rendered on the header's bottom edge. */
  nav?: ReactNode;
  /** Detail pages: the first crumb is the back target. */
  breadcrumbs?: PageBreadcrumb[];
}

type PathPattern = 'list-page' | 'record-page' | 'form' | 'standard' | undefined;

/** The padding takes the back link's wider hit area inside the clip; the margin keeps the row in place. */
function pathClass(pattern: PathPattern) {
  const base =
    'flex min-h-11 min-w-0 items-center gap-1.5 overflow-hidden pl-4 text-action font-medium text-muted-foreground md:min-h-0 -mx-4';
  // A list's path shares the title's line on the phone and takes its own above it on the desktop.
  if (pattern === 'list-page') return cn(base, 'max-md:-mb-1 md:w-full');
  return cn(
    base,
    'md:mb-2',
    pattern === 'standard' && 'flex-1',
    pattern === 'standard' || pattern === 'form'
      ? 'max-md:mr-0'
      : 'pr-[calc(var(--shell-actions)+--spacing(4))]',
  );
}

/** The way to a detail page; its first crumb is the way back. */
function PagePath({
  breadcrumbs,
  pattern,
  nameToCome,
}: {
  breadcrumbs: PageBreadcrumb[];
  pattern: PathPattern;
  nameToCome?: boolean | undefined;
}) {
  const standard = pattern === 'standard';
  // On the desktop a record's path reads „Bereich › Name“. Alone, the area needs the arrow to read as the way back.
  const alone = breadcrumbs.length === 1 && !nameToCome;
  const list = pattern === 'list-page';
  const backHref = breadcrumbs[0]?.href;
  return (
    <nav aria-label="Pfad" className={pathClass(pattern)}>
      {backHref ? (
        <Link
          href={backHref}
          // The padding widens the hit area past 44 px and the margin takes it back out of the layout,
          // so the arrow keeps its place beside the crumb that follows.
          className={cn(
            '-mx-4 flex shrink-0 items-center gap-1 px-4 text-primary-text transition-colors hover:text-foreground',
            pattern && 'max-md:mr-0 max-md:text-foreground',
            (standard || list || pattern === 'form') && 'min-h-11 md:min-h-0',
            PRESS_FEEDBACK_CLASS,
            FIELD_WORKER_TARGET_CLASS,
          )}
        >
          <ArrowLeft
            className={cn(pattern ? 'size-5.5 md:size-4' : 'size-4', standard && !alone && 'md:hidden')}
          />
          <span
            className={standard || list || pattern === 'form' ? 'max-md:sr-only' : 'sr-only sm:not-sr-only'}
          >
            {breadcrumbs[0]?.label}
          </span>
        </Link>
      ) : (
        <span className="shrink-0">{breadcrumbs[0]?.label}</span>
      )}
      {breadcrumbs.slice(1).map((crumb, index) => (
        <span
          key={index}
          className={cn('flex min-w-0 items-center gap-1.5', standard && crumb.href && 'max-md:hidden')}
        >
          {/* Phones show only the back arrow for the first crumb; a separator after it would stand alone. */}
          <ChevronRight
            className={cn(
              'size-3.5 shrink-0',
              standard && 'hidden md:block',
              !standard && index === 0 && backHref && 'hidden sm:block',
            )}
          />
          {crumb.href ? (
            <Link
              href={crumb.href}
              className={cn(
                'inline-flex items-center truncate text-primary-text transition-colors hover:text-foreground',
                PRESS_FEEDBACK_CLASS,
                FIELD_WORKER_TARGET_CLASS,
              )}
            >
              {crumb.label}
            </Link>
          ) : (
            <span
              className={cn(
                // The phone's bar holds two lines, so a long record number wraps instead of ending early.
                standard
                  ? 'record-number line-clamp-2 tabular-nums max-md:text-foreground md:line-clamp-1'
                  : 'truncate text-foreground',
              )}
            >
              {crumb.label}
            </span>
          )}
        </span>
      ))}
    </nav>
  );
}

// Phone actions and their placeholders share a 44 px minimum target. A menu
// trigger replaces its Button's data-slot, so match the button element too.
function headerActionsClass(pattern: PageHeaderProps['pattern']) {
  return cn(
    pattern && 'max-md:hidden',
    'flex max-w-full shrink-0 flex-wrap items-center gap-2 max-sm:[&_:is(button,[data-slot=button],[data-slot=skeleton])]:min-h-11 max-sm:[&_:is(button,[data-slot=button],[data-slot=skeleton])]:min-w-11',
  );
}

function HeaderSummary({ children, phoneAction }: { children: ReactNode; phoneAction: ReactNode }) {
  return (
    <div
      className={cn(
        'order-last mt-1 w-full sm:mt-2 md:mt-1 md:@max-3xl:-mt-2',
        phoneAction && 'max-md:hidden',
      )}
    >
      <div className="-mr-(--shell-actions)">
        <div className="min-h-5 break-words text-action text-muted-foreground max-md:-mx-4 max-md:border-t max-md:px-4 max-md:pt-3 sm:max-md:-mx-6 sm:max-md:px-6">
          {children}
        </div>
      </div>
    </div>
  );
}

/**
 * The one page header: sticky inside the page column, one title style, one
 * padding. Area headers put `AreaNav` in `nav`; detail pages pass
 * `breadcrumbs`; in-page state tabs never live here (design canon). On a phone
 * its first line is as tall as the app shell's search and report, and leaves
 * the right end to them.
 */
export function PageHeader(props: PageHeaderProps) {
  const { pattern, title, eyebrow, subtitle, badges, actions, nav, breadcrumbs } = props;
  if (pattern === 'record-page')
    return <RecordHeader title={title} actions={actions} breadcrumbs={breadcrumbs} />;
  const form = pattern === 'form';
  // A chat's desktop header is one 60 px bar, its title level with the „Chats“ column beside it.
  const chat = pattern === 'chat-page';
  // A list's path stands in the title's own block, so the rest of its header stays a list's.
  const path = breadcrumbs !== undefined && breadcrumbs.length > 0 && breadcrumbs;
  const listPath = pattern === 'list-page' && path;
  const hasPath = Boolean(path) && !listPath;
  // Breadcrumb pages retain their detail layout until their move to RecordPage.
  const detail = hasPath && !form;

  const summary = !hasPath && Boolean(subtitle);
  const heading = (
    <div
      className={cn(
        'min-w-0 flex-1 basis-40',
        // Beside the phone's search and report, a short title shares its line with the page's button.
        !hasPath && 'max-md:pt-2',
        !hasPath && !eyebrow && 'max-md:basis-[min-content]',
      )}
    >
      {eyebrow && (
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{eyebrow}</p>
      )}
      {/* The title's line, also while a skeleton bar stands in for the title. */}
      <div className="flex min-h-7 min-w-0 flex-wrap items-center gap-2 sm:min-h-8">
        <h1 className={cn('min-w-0 break-words', PAGE_TITLE_CLASS, form && 'text-base')}>{title}</h1>
        {badges}
      </div>
      {detail && subtitle && (
        <p className="mt-0.5 break-words text-action text-muted-foreground">{subtitle}</p>
      )}
    </div>
  );

  return (
    <header
      data-page-header={detail ? '' : 'page'}
      {...(pattern ? { 'data-pattern-region': 'header' } : {})}
      className={cn(
        'sticky top-0 z-10 shrink-0 border-b bg-background px-4 pt-1 sm:px-6',
        props.phoneAction && 'md:px-8 2xl:px-10',
        detail ? 'md:pt-4' : chat ? 'md:border-0 md:pt-0' : 'md:border-0 md:pt-7 2xl:pt-8',
        (nav || (summary && !props.phoneAction)) && 'border-0',
        form && 'grid items-center pb-1 max-md:grid-cols-[auto_minmax(0,1fr)] md:block md:pb-0',
      )}
    >
      {path && !listPath && <PagePath breadcrumbs={path} pattern={form ? 'form' : undefined} />}

      <div
        className={cn(
          'flex flex-wrap items-start gap-x-4 gap-y-2',
          !detail && 'pr-(--shell-actions)',
          props.phoneAction ? 'pb-2' : !form && !summary && (nav ? 'pb-2' : 'pb-3 sm:pb-4'),
          !detail && !nav && 'md:pb-0',
          chat && 'md:min-h-15 md:items-center',
        )}
      >
        {listPath && <PagePath breadcrumbs={listPath} pattern="list-page" />}
        {summary ? (
          // Desktop wraps actions around the whole title block. On a phone the
          // title and summary are flex items, with the summary below the controls.
          // The calendar's narrow pane does the same, so its counts fit in two lines.
          <div className="contents min-w-0 flex-1 basis-40 md:block md:@max-3xl:contents">
            {heading}
            <HeaderSummary phoneAction={props.phoneAction}>{subtitle}</HeaderSummary>
          </div>
        ) : (
          heading
        )}
        <HeaderActions pattern={pattern} actions={actions} phoneAction={props.phoneAction} />
      </div>

      {form && subtitle && (
        <div className="min-h-5 break-words text-action text-muted-foreground max-md:hidden md:mt-1">
          {subtitle}
        </div>
      )}
      {nav}
    </header>
  );
}

/** A title that fits on one line leaves the rest of the space to the body. */
export function RecordHeading({ children, standard = false }: { children: ReactNode; standard?: boolean }) {
  return (
    <h1 className={cn('min-h-7 text-2xl font-semibold max-md:leading-7 md:min-h-8', !standard && 'md:pr-48')}>
      {children}
    </h1>
  );
}

/** On phones only the rail stays put. On desktop the controls float
 * beside the title, leaving precisely their actual width and a gap out of its line. */
export function StandardRecordHeader({
  breadcrumbs,
  nameToCome,
  actions,
}: {
  breadcrumbs: PageBreadcrumb[];
  /** The record's own entry is still loading, so the path already keeps its final look. */
  nameToCome?: boolean | undefined;
  actions: ReactNode;
}) {
  return (
    <header
      data-page-header=""
      data-pattern-region="header"
      className="top-0 z-10 -mx-4 flex h-14 items-center border-b bg-background px-4 sticky md:static md:block md:h-auto md:border-0"
    >
      <PagePath pattern="standard" breadcrumbs={breadcrumbs} nameToCome={nameToCome} />
      <div className="flex items-center gap-2 pr-(--shell-actions) md:float-right md:ml-4">{actions}</div>
    </header>
  );
}

function RecordHeader({
  title,
  actions,
  breadcrumbs,
}: {
  title: ReactNode;
  actions: ReactNode;
  breadcrumbs: PageBreadcrumb[] | undefined;
}) {
  return (
    <header
      data-page-header=""
      data-pattern-region="header"
      className="relative shrink-0 border-b bg-background px-4 py-1 md:border-0 md:px-8 md:pt-7 md:pb-0 2xl:px-10 2xl:pt-8"
    >
      <div className="max-md:pr-11">
        {breadcrumbs && <PagePath pattern="record-page" breadcrumbs={breadcrumbs} />}
      </div>
      <div className="hidden md:block">{title}</div>
      <div className="absolute top-1 right-[calc(var(--shell-actions)+--spacing(4))] flex items-center gap-2 md:top-13.5 md:right-8 2xl:top-14.5 2xl:right-10">
        {actions}
      </div>
    </header>
  );
}

function HeaderActions({
  pattern,
  actions,
  phoneAction,
}: {
  pattern: PageHeaderProps['pattern'];
  actions: ReactNode;
  phoneAction: ReactNode;
}) {
  return (
    <>
      {actions && (
        <div className={cn(headerActionsClass(pattern), phoneAction && 'max-md:hidden')}>{actions}</div>
      )}
      {phoneAction && <div className="shrink-0 md:hidden">{phoneAction}</div>}
    </>
  );
}
