import type { ReactNode, Ref } from 'react';
import { PageHeader } from './page-header';
import { PageBody, PageShell } from './page-shell';
import { cn } from '@/lib/utils';

export function CalendarPage({ embedded, children }: { embedded: boolean; children: ReactNode }) {
  return embedded ? children : <PageShell>{children}</PageShell>;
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
        {queue && <div className="flex items-center justify-end gap-2 max-md:order-last">{queue}</div>}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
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

/** The grid owns both scroll axes. Start already supplies the page body. */
export function CalendarColumn({ embedded, children }: { embedded: boolean; children: ReactNode }) {
  const className = 'flex min-w-0 flex-col overflow-hidden p-0 pb-0 sm:p-0 sm:pb-0';
  return embedded ? (
    <div className={cn('min-h-0 flex-1', className)}>{children}</div>
  ) : (
    <PageBody className={className}>{children}</PageBody>
  );
}
