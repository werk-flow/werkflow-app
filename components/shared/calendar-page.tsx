'use client';
import { useContext, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { EmbeddedCalendarContext } from '@/components/kalender/embedded-calendar-context';
import { PageHeader } from './page-header';
import { PageBody, PageShell } from './page-shell';

export function CalendarPage({ embedded, children }: { embedded: boolean; children: ReactNode }) {
  // One scrollbar gutter for the title, tools and results. Start already provides it.
  if (embedded) return <EmbeddedCalendarContext value>{children}</EmbeddedCalendarContext>;
  return (
    <PageShell pattern="list-page">
      <PageBody className="flex flex-col overflow-hidden p-0 pb-0 sm:p-0 sm:pb-0">{children}</PageBody>
    </PageShell>
  );
}

/** Before the first read there are no safe date controls or planning actions. */
export function CalendarNotice({ embedded = false, children }: { embedded?: boolean; children: ReactNode }) {
  return (
    <CalendarPage embedded={embedded}>
      <PageHeader title="Kalender" {...(embedded ? {} : { pattern: 'list-page' })} />
      <div
        data-pattern-region={embedded ? undefined : 'results'}
        className="min-h-0 overflow-y-auto px-4 sm:px-6"
      >
        {children}
      </div>
    </CalendarPage>
  );
}

type CalendarPageHeaderProps = {
  officeWeek: boolean;
  summary: ReactNode;
  phonePeriod: ReactNode;
  action: ReactNode;
  phoneAction: ReactNode;
  queue?: ReactNode;
  tabs: ReactNode;
  navigation: ReactNode;
  tools: ReactNode;
};

/** The period belongs to the title. On narrow screens it shares the arrows' line. */
export function CalendarPageHeader({
  officeWeek,
  summary,
  phonePeriod,
  action,
  phoneAction,
  queue,
  tabs,
  navigation,
  tools,
}: CalendarPageHeaderProps) {
  const embedded = useContext(EmbeddedCalendarContext);
  const figures = queue && (
    <div
      data-pattern-region={embedded ? undefined : 'figures'}
      className="flex items-center justify-end gap-2 order-last md:order-first"
    >
      {queue}
    </div>
  );
  return (
    <div className="@container overflow-y-auto">
      <PageHeader
        {...(embedded ? {} : { pattern: 'list-page' })}
        title="Kalender"
        actions={embedded ? action : <div data-pattern-region="primary">{action}</div>}
        phoneAction={phoneAction}
        subtitle={
          queue ? (
            <div className="flex">
              <span aria-hidden className="h-10 @3xl:hidden" />
              <div className="min-w-0">{summary}</div>
            </div>
          ) : (
            summary
          )
        }
      />
      <div
        className={cn(
          'flex flex-col gap-2 px-4 py-2 sm:px-6 md:px-8 2xl:px-10',
          officeWeek && 'md:py-2.5',
          'md:pt-4',
        )}
      >
        {figures}
        <div className={cn('@container flex flex-wrap items-center gap-2', officeWeek && 'md:gap-2.5')}>
          <div data-pattern-region={embedded ? undefined : 'tabs'} className="min-w-0">
            {tabs}
          </div>
          <div
            data-pattern-region={embedded ? undefined : 'tools'}
            className="flex items-center gap-0.5 max-md:order-first max-md:w-full"
          >
            <div className="mr-auto text-action text-muted-foreground md:hidden">{phonePeriod}</div>
            {navigation}
          </div>
          <div
            data-pattern-region={embedded ? undefined : 'filters'}
            className={cn(
              'ml-auto flex items-center gap-2',
              officeWeek && 'md:gap-2.5',
              queue && 'min-w-40 justify-end',
            )}
          >
            {tools}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Phone lists have their own inset. A desktop calendar lines up with its tools. */
export function CalendarColumn({ children }: { children: ReactNode }) {
  const embedded = useContext(EmbeddedCalendarContext);
  return (
    <div
      data-pattern-region={embedded ? undefined : 'results'}
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden sm:px-6 md:px-8 2xl:px-10"
    >
      {children}
    </div>
  );
}
