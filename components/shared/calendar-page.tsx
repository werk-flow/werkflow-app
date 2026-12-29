'use client';
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useHydrated } from '@/hooks/use-hydrated';
import { cn } from '@/lib/utils';
import { EmbeddedCalendarContext } from '@/components/kalender/embedded-calendar-context';
import { PageHeader } from './page-header';
import { PageBody, PageShell } from './page-shell';

/** A single queue follows the calendar pane, including Start's narrower column. */
export function useCalendarQueue(active: boolean, phone: boolean, total?: number) {
  const [wide, setWide] = useState(false);
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const header = useCallback(
    (pane: HTMLDivElement | null) => {
      if (!active || phone || !pane) return;
      function measure(node: HTMLDivElement) {
        if (node.clientWidth) setWide(node.clientWidth >= 1536);
      }
      measure(pane);
      const observer = new ResizeObserver(() => measure(pane));
      observer.observe(pane);
      return () => observer.disconnect();
    },
    [active, phone],
  );
  const layout: 'rail' | 'row' = active && !phone && wide ? 'rail' : 'row';
  return useMemo(
    () => ({
      layout,
      header,
      target,
      setTarget,
      phone: active && phone,
      total: active ? total : undefined,
    }),
    [active, header, layout, target, phone, total],
  );
}

export const CalendarQueueContext = createContext<ReturnType<typeof useCalendarQueue> | null>(null);

/** Outside the sticky dates and their hidden loading placeholders. */
export function CalendarPhoneQueueSlot() {
  const { phone, setTarget } = useContext(CalendarQueueContext) ?? {};
  return phone ? <div ref={setTarget} className="px-4 pb-4" /> : null;
}

/** Keep the same portal host as the week replaces its loading strip. A new host
 * would discard an open planning dialog and the queue's last successful read. */
function CalendarQueuePosition({ children }: { children: ReactNode }) {
  const target = useContext(CalendarQueueContext)?.target;
  const inline = useRef<HTMLDivElement>(null);
  const hydrated = useHydrated();
  const host = useMemo(() => (hydrated ? document.createElement('div') : null), [hydrated]);
  useLayoutEffect(() => {
    if (!host) return;
    (target ?? inline.current)?.appendChild(host);
    return () => host.remove();
  }, [target, host]);
  return (
    <div ref={inline} hidden={!!target} className="order-last md:order-first">
      {host ? createPortal(children, host) : children}
    </div>
  );
}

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
  summary: ReactNode;
  phoneWeek?: boolean;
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
  summary,
  phoneWeek,
  phonePeriod,
  action,
  phoneAction,
  queue,
  tabs,
  navigation,
  tools,
}: CalendarPageHeaderProps) {
  const embedded = useContext(EmbeddedCalendarContext);
  const slot = useContext(CalendarQueueContext);
  // The route skeleton has no saved view yet. Only the office week reserves a phone queue.
  const week = phoneWeek ?? slot?.phone;
  const figures = queue && (
    <div
      data-pattern-region={embedded ? undefined : 'figures'}
      className="flex items-center justify-end gap-2"
    >
      {queue}
    </div>
  );
  const period = (
    <>
      {summary}
      {slot?.total != null && <> · {slot.total} ohne Termin</>}
    </>
  );
  return (
    // At 320 × 360 Start needs three sevenths of its pane for the sticky dates and retry.
    // Scroll focused controls clear of the sticky title and the bottom edge.
    <div
      ref={slot?.header}
      className={cn('@container overflow-y-auto', week && 'max-h-4/7 scroll-pt-16 scroll-pb-2.5')}
    >
      <PageHeader
        {...(embedded ? {} : { pattern: 'list-page' })}
        title="Kalender"
        actions={embedded ? action : <div data-pattern-region="primary">{action}</div>}
        phoneAction={phoneAction}
        subtitle={queue ? <div className="@max-3xl:min-h-10">{period}</div> : period}
      />
      <div
        className={cn(
          'flex flex-col gap-2 px-4 sm:px-6 md:px-8 md:pt-4 2xl:px-10',
          week ? 'pt-3 pb-2.5' : 'py-2',
        )}
      >
        {figures && <CalendarQueuePosition>{figures}</CalendarQueuePosition>}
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
  const { layout, setTarget } = useContext(CalendarQueueContext) ?? {};
  return (
    <div className="flex min-h-0 min-w-0 flex-1 md:gap-7 overflow-hidden sm:px-6 md:px-8 2xl:px-10">
      {layout === 'rail' && <div className="w-72 shrink-0 overflow-y-auto" ref={setTarget} />}
      <div
        data-pattern-region={embedded ? undefined : 'results'}
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      >
        {children}
      </div>
    </div>
  );
}
