'use client';

import { useContext, type ReactNode, type Ref } from 'react';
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

/** The period belongs to the title. On narrow screens it shares the arrows' line. */
export function CalendarPageHeader({
  headerRef,
  summary,
  phonePeriod,
  action,
  phoneAction,
  queue,
  tabs,
  navigation,
  tools,
}: {
  headerRef?: Ref<HTMLDivElement>;
  summary: ReactNode;
  phonePeriod: ReactNode;
  action: ReactNode;
  phoneAction: ReactNode;
  queue?: ReactNode;
  tabs: ReactNode;
  navigation: ReactNode;
  tools: ReactNode;
}) {
  const embedded = useContext(EmbeddedCalendarContext);
  return (
    <div ref={headerRef} className="@container shrink-0">
      <PageHeader
        {...(embedded ? {} : { pattern: 'list-page' })}
        title="Kalender"
        actions={embedded ? action : <div data-pattern-region="primary">{action}</div>}
        phoneAction={phoneAction}
        subtitle={queue ? <div className="@max-3xl:min-h-10">{summary}</div> : summary}
      />
      <div className="flex flex-col gap-2 px-4 py-2 sm:px-6 md:px-8 md:pt-4 2xl:px-10">
        {queue && (
          <div
            data-pattern-region={embedded ? undefined : 'figures'}
            className="flex items-center justify-end gap-2 order-last md:order-first"
          >
            {queue}
          </div>
        )}
        <div className="@container flex flex-wrap items-center gap-2">
          <div
            data-pattern-region={embedded ? undefined : 'tabs'}
            className={queue ? 'min-w-0 @max-xs:w-full' : 'min-w-0'}
          >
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
            className="ml-auto flex items-center gap-2"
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
