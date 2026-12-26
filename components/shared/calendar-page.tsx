import type { ReactNode, Ref } from 'react';
import { PageHeader } from './page-header';
import { PageBody, PageShell } from './page-shell';

export function CalendarPage({ embedded, children }: { embedded: boolean; children: ReactNode }) {
  // One scrollbar gutter for the title, tools and results. Start already provides it.
  if (embedded) return children;
  return (
    <PageShell>
      <PageBody className="flex flex-col overflow-hidden p-0 pb-0 sm:p-0 sm:pb-0">{children}</PageBody>
    </PageShell>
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
  return (
    <div ref={headerRef} className="shrink-0">
      <PageHeader title="Kalender" actions={action} phoneAction={phoneAction} subtitle={summary} />
      <div className="flex flex-col gap-2 px-4 py-2 sm:px-6 md:px-8 md:pt-4 2xl:px-10">
        {queue && (
          <div className="flex items-center justify-end gap-2 order-last md:order-first">{queue}</div>
        )}
        <div className="@container flex flex-wrap items-center gap-2">
          {tabs}
          <div className="flex items-center gap-0.5 max-md:order-first max-md:w-full">
            <div className="mr-auto text-action text-muted-foreground md:hidden">{phonePeriod}</div>
            {navigation}
          </div>
          <div className="ml-auto flex items-center gap-2">{tools}</div>
        </div>
      </div>
    </div>
  );
}

/** Phone lists have their own inset. A desktop calendar lines up with its tools. */
export function CalendarColumn({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden sm:px-6 md:px-8 2xl:px-10">
      {children}
    </div>
  );
}
