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
  title: ReactNode;
  /** Area name above the title on subpages ("Zeiterfassung" over "Zeitkonto"). */
  eyebrow?: string;
  subtitle?: ReactNode;
  badges?: ReactNode;
  actions?: ReactNode;
  /** Route-level subnavigation (`AreaNav`); rendered on the header's bottom edge. */
  nav?: ReactNode;
  /** Detail pages: the first crumb is the back target. */
  breadcrumbs?: PageBreadcrumb[];
}

/**
 * The one page header: sticky inside the page column, one title style, one
 * padding. Area headers put `AreaNav` in `nav`; detail pages pass
 * `breadcrumbs`; in-page state tabs never live here (design canon).
 */
export function PageHeader({ title, eyebrow, subtitle, badges, actions, nav, breadcrumbs }: PageHeaderProps) {
  const backHref = breadcrumbs?.[0]?.href;

  return (
    <header
      data-page-header=""
      className="sticky top-0 z-10 shrink-0 border-b bg-background px-4 pt-3 sm:px-6 sm:pt-4"
    >
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav
          aria-label="Pfad"
          // The padding takes the back link's wider hit area inside the clip; the margin keeps the row in place.
          className="-mx-4 mb-2 flex min-w-0 items-center gap-1.5 overflow-hidden px-4 text-sm text-muted-foreground"
        >
          {backHref ? (
            <Link
              href={backHref}
              // The padding widens the hit area past 44 px and the margin takes it back out of the layout,
              // so the arrow keeps its place beside the crumb that follows.
              className={cn(
                '-mx-4 flex shrink-0 items-center gap-1 px-4 transition-colors hover:text-foreground',
                PRESS_FEEDBACK_CLASS,
                FIELD_WORKER_TARGET_CLASS,
              )}
            >
              <ArrowLeft className="size-4" />
              <span className="sr-only sm:not-sr-only">{breadcrumbs[0]?.label}</span>
            </Link>
          ) : (
            <span className="shrink-0">{breadcrumbs[0]?.label}</span>
          )}
          {breadcrumbs.slice(1).map((crumb, index) => (
            <span key={index} className="flex min-w-0 items-center gap-1.5">
              {/* Phones show only the back arrow for the first crumb; a separator after it would stand alone. */}
              <ChevronRight
                className={
                  index === 0 && backHref ? 'hidden size-3.5 shrink-0 sm:block' : 'size-3.5 shrink-0'
                }
              />
              {crumb.href ? (
                <Link
                  href={crumb.href}
                  className={cn(
                    'inline-flex items-center truncate transition-colors hover:text-foreground',
                    PRESS_FEEDBACK_CLASS,
                    FIELD_WORKER_TARGET_CLASS,
                  )}
                >
                  {crumb.label}
                </Link>
              ) : (
                <span className="truncate text-foreground">{crumb.label}</span>
              )}
            </span>
          ))}
        </nav>
      )}

      <div className={nav ? 'pb-2' : 'pb-3 sm:pb-4'}>
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-40">
            {eyebrow && (
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{eyebrow}</p>
            )}
            {/* The title's line, also while a skeleton bar stands in for the title. */}
            <div className="flex min-h-7 min-w-0 flex-wrap items-center gap-2 sm:min-h-8">
              <h1 className={cn('min-w-0 break-words', PAGE_TITLE_CLASS)}>{title}</h1>
              {badges}
            </div>
            {subtitle && <p className="mt-0.5 break-words text-sm text-muted-foreground">{subtitle}</p>}
          </div>
          {/* Phones: every header action is at least 44 px in both directions
              (design canon, touch targets); desktop keeps the compact sizes.
              `button` also covers a Button inside a menu trigger, whose
              `data-slot` the trigger replaces. */}
          {actions && (
            <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2 [&_:is(button,[data-slot=button])]:min-h-11 [&_:is(button,[data-slot=button])]:min-w-11 sm:[&_:is(button,[data-slot=button])]:min-h-0 sm:[&_:is(button,[data-slot=button])]:min-w-0">
              {actions}
            </div>
          )}
        </div>
      </div>

      {nav}
    </header>
  );
}
