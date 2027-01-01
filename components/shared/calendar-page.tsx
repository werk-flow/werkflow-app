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
import { ChevronDown, Plus, Undo2, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useHydrated } from '@/hooks/use-hydrated';
import { CalendarUndatedSkeleton } from '@/components/kalender/calendar-undated-skeleton';
import { EmbeddedCalendarContext } from '@/components/kalender/embedded-calendar-context';
import { PageHeader } from './page-header';
import { waitsForPlace } from './page-body-place';
import { PageBody, PageShell } from './page-shell';
import { SectionTitle } from './section-title';

// React moves the independent queue between the live and disabled date strips.
// While the host is detached the list can shrink enough to clamp scrollTop.
function usePhoneQueueSlot(target: HTMLDivElement | null, setTarget: (node: HTMLDivElement | null) => void) {
  const saved = useRef<{
    scroller: Element;
    offset: number;
    focused: HTMLElement | null;
    visible: boolean;
  } | null>(null);
  useLayoutEffect(() => {
    const previous = saved.current;
    saved.current = null;
    if (!previous || !target) return;
    const { scroller, offset, focused, visible } = previous;
    if (!scroller.contains(target)) return;
    // A page that comes back gets its place from `keepPlace`.
    if (!waitsForPlace(scroller)) scroller.scrollTop = offset;
    if (!focused || !target.contains(focused) || document.activeElement !== document.body) return;
    focused.focus({ preventScroll: true });
    // A worker who has scrolled past the job must stay with the later visits.
    if (!visible) return;
    // The shell can briefly give the pane zero height during recovery.
    // Wait for its actual bounds and respect any intervening focus or scroll.
    const restored = scroller.scrollTop;
    const observer = new ResizeObserver(() => {
      const pane = scroller.getBoundingClientRect();
      if (!pane.height) return;
      observer.disconnect();
      if (document.activeElement !== focused || scroller.scrollTop !== restored) return;
      const card = focused.getBoundingClientRect();
      const strip = scroller.querySelector('[data-week-part]')?.getBoundingClientRect();
      if (card.top < Math.max(pane.top, strip?.bottom ?? pane.top) || card.bottom > pane.bottom)
        focused.scrollIntoView({ block: 'center', inline: 'nearest' });
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [target]);
  return useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      setTarget(node);
      return () => {
        setTarget(null);
        const scroller = node.closest('[data-calendar-scroll-container]');
        if (!scroller) return;
        const active = document.activeElement;
        const focused = active instanceof HTMLElement && node.contains(active) ? active : null;
        const pane = scroller.getBoundingClientRect();
        const card = focused?.getBoundingClientRect();
        saved.current = {
          scroller,
          offset: scroller.scrollTop,
          focused,
          visible: !!card && card.bottom > pane.top && card.top < pane.bottom,
        };
      };
    },
    [setTarget],
  );
}

type QueueFocus = { focused: HTMLElement; host: Element };

function queueFocus(): QueueFocus | null {
  const focused = document.activeElement;
  const host = focused?.closest('[data-portal-host]');
  return host && focused instanceof HTMLElement ? { focused, host } : null;
}

/** A single queue follows the calendar pane, including Start's narrower column. */
export function useCalendarQueue(
  active: boolean,
  phone: boolean,
  options?: { total: number | undefined; inert: boolean },
) {
  const { total, inert } = options ?? {};
  const hydrated = useHydrated();
  // The server does not know the pane width. CSS chooses a placeholder until
  // hydration, then the portal keeps one interactive queue through every resize.
  const firstFrame = active && !hydrated;
  const [wide, setWide] = useState(false);
  const crossing = useRef<QueueFocus | null>(null);
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const phoneSlot = usePhoneQueueSlot(target, setTarget);
  const takeCrossing = useCallback(() => {
    const moved = crossing.current;
    crossing.current = null;
    return moved;
  }, []);
  const header = useCallback(
    (pane: HTMLDivElement | null) => {
      if (!active || phone || !pane) return;
      let before: boolean | null = null;
      function measure(node: HTMLDivElement) {
        if (!node.clientWidth) return;
        const next = node.clientWidth >= 1536;
        // Moving the queue drops its focus, so remember it while it still stands.
        if (next !== before) crossing.current = queueFocus();
        before = next;
        setWide(next);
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
      active,
      firstFrame,
      inert: active && phone && !!inert,
      layout,
      header,
      target,
      setTarget,
      phoneSlot,
      takeCrossing,
      phone: active && phone,
      total: active ? total : undefined,
    }),
    [active, firstFrame, header, inert, layout, target, phone, phoneSlot, takeCrossing, total],
  );
}

export const CalendarQueueContext = createContext<ReturnType<typeof useCalendarQueue> | null>(null);

/** Outside the sticky dates and their hidden loading placeholders. */
export function CalendarPhoneQueueSlot({ empty = false }: { empty?: boolean }) {
  const { firstFrame, phone, phoneSlot } = useContext(CalendarQueueContext) ?? {};
  if (firstFrame)
    return (
      // An empty week has no dates: its queue then stands in the toolbar, whose inset is smaller.
      <div className={empty ? 'px-4 pb-2 sm:hidden' : 'px-4 pb-4'}>
        <CalendarUndatedSkeleton />
      </div>
    );
  return phone ? <div ref={phoneSlot} className="px-4 pb-4" /> : null;
}

/** Keep the same portal host as the week replaces its loading strip. A new host
 * would discard an open planning dialog and the queue's last successful read. */
function CalendarQueuePosition({ children }: { children: ReactNode }) {
  const { target, firstFrame, takeCrossing } = useContext(CalendarQueueContext) ?? {};
  const inline = useRef<HTMLDivElement>(null);
  const hydrated = useHydrated();
  const host = useMemo(() => {
    if (!hydrated) return null;
    const node = document.createElement('div');
    node.dataset.portalHost = '';
    return node;
  }, [hydrated]);
  useLayoutEffect(() => {
    if (!host) return;
    (target ?? inline.current)?.appendChild(host);
    target?.style.removeProperty('min-height');
    const moved = takeCrossing?.();
    // Focus that is still somewhere is the user's own.
    if (moved?.host === host && document.activeElement === document.body) {
      // The row names fewer jobs than the rail.
      const kept = host.contains(moved.focused) ? moved.focused : host.querySelector('section');
      kept?.focus();
    }
    return () => {
      // A hidden page lets the queue go until it shows again. Its space stays, or a pane
      // that was scrolled near its end would come back shorter and lose the place.
      if (target) target.style.minHeight = `${target.getBoundingClientRect().height}px`;
      host.remove();
    };
  }, [target, host, takeCrossing]);
  return (
    <div
      ref={inline}
      hidden={!!target}
      className={cn('order-last md:order-first', firstFrame && 'hidden sm:block @[1536px]:hidden')}
    >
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
      {!embedded && <PageHeader title="Kalender" pattern="list-page" />}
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

/** A narrow pane keeps a second line for the counts, which arrive after the period. */
function calendarSubtitle(summary: ReactNode, total: number | undefined) {
  return (
    <div className="flex">
      <span aria-hidden className="h-10 @3xl:hidden" />
      <div className="min-w-0">
        {summary}
        {/* One text: a digit of another width then moves nothing behind it. */}
        {total != null && ` · ${total} ohne Termin`}
      </div>
    </div>
  );
}

/** Start owns the page's title. On the phone its switch already names the pane, and the period stands at the arrows. */
function EmbeddedTitle({ subtitle, action }: { subtitle: ReactNode; action: ReactNode }) {
  return (
    <div className="hidden items-start gap-4 px-4 pt-4 sm:px-6 md:flex md:px-8 2xl:px-10">
      <div className="min-w-0 flex-1">
        <SectionTitle as="h2" className="text-foreground">
          Kalender
        </SectionTitle>
        <div className="mt-1 text-action text-muted-foreground">{subtitle}</div>
      </div>
      {action}
    </div>
  );
}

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
  const slot = useContext(CalendarQueueContext);
  // Start has the page's title bar above both panes. Standalone Kalender must
  // keep its own in place while the short toolbar scrolls.
  const pinTitle = slot?.inert && !embedded;
  const figures = queue && (
    <div
      data-pattern-region={embedded ? undefined : 'figures'}
      className="flex items-center justify-end gap-2"
    >
      {queue}
    </div>
  );
  return (
    // The pane width, not the viewport, decides whether Start has room for a rail.
    <div
      ref={slot?.header}
      className={cn('@container overflow-y-auto', slot?.inert && 'order-first', pinTitle && 'flex flex-col')}
    >
      <div className={slot?.inert && embedded ? undefined : 'contents'}>
        {embedded ? (
          <EmbeddedTitle subtitle={calendarSubtitle(summary, slot?.total)} action={action} />
        ) : (
          <PageHeader
            pattern="list-page"
            title="Kalender"
            actions={<div data-pattern-region="primary">{action}</div>}
            phoneAction={<div data-pattern-region="primary">{phoneAction}</div>}
            subtitle={calendarSubtitle(summary, slot?.total)}
          />
        )}
      </div>
      <div
        className={cn(
          'flex flex-col gap-2 px-4 py-2 sm:px-6 md:px-8 2xl:px-10',
          pinTitle && 'overflow-y-auto',
          officeWeek && 'md:py-2.5',
          'md:pt-4',
        )}
      >
        {figures && <CalendarQueuePosition>{figures}</CalendarQueuePosition>}
        <div className={cn('@container flex flex-wrap items-center gap-2', officeWeek && 'md:gap-2.5')}>
          <div data-pattern-region={embedded ? undefined : 'tabs'} className="min-w-0 md:order-first">
            {tabs}
          </div>
          <div
            data-pattern-region={embedded ? undefined : 'tools'}
            className="order-first flex items-center gap-0.5 max-md:w-full"
          >
            {/* A long week takes a third line at 320 px. It uses the padding, so the toolbar keeps its height. */}
            <div className="-my-1.5 mr-auto text-action text-muted-foreground md:hidden">{phonePeriod}</div>
            {navigation}
            {embedded && <div className="ml-1.5 md:hidden">{phoneAction}</div>}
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

/** The create action beside the phone's title is an icon alone, so it is larger than one in a button. */
export function CalendarPhoneActionIcon() {
  return <Plus className="size-5.5" />;
}

/** The icon beside a banner's undo action. */
export function CalendarUndoIcon() {
  return <Undo2 className="size-3.5" />;
}

/** The team filter's button and its placeholder. A null count means every member. */
export function MemberFilterLabel({ count }: { count: number | null }) {
  return (
    <>
      <Users aria-hidden />
      <span className="hidden font-normal text-muted-foreground sm:inline">Team:</span>
      <span>{count ?? 'Alle'}</span>
      <ChevronDown aria-hidden className="hidden @2xl:block" />
    </>
  );
}

/** Phone lists have their own inset. A desktop calendar lines up with its tools. */
export function CalendarColumn({ children }: { children: ReactNode }) {
  const embedded = useContext(EmbeddedCalendarContext);
  const { firstFrame, layout, setTarget } = useContext(CalendarQueueContext) ?? {};
  return (
    <div className="@container flex min-h-0 min-w-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 md:gap-7 overflow-hidden sm:px-6 md:px-8 2xl:px-10">
        {firstFrame && (
          <div className="hidden w-72 shrink-0 overflow-y-auto @[1536px]:block">
            <CalendarUndatedSkeleton layout="rail" />
          </div>
        )}
        {layout === 'rail' && <div className="w-72 shrink-0 overflow-y-auto" ref={setTarget} />}
        <div
          data-pattern-region={embedded ? undefined : 'results'}
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        >
          {children}
        </div>
      </div>
    </div>
  );
}
