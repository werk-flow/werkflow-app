import type { ReactElement, ReactNode } from 'react';

import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { SectionTitle } from '@/components/shared/section-title';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

// A page of two panes: a result that scrolls in itself, such as the calendar, and a side list. From `xl` on they
// stand side by side and each scrolls on its own. Below it `tabs` shows one at a time. The live page and its loading
// view share these parts, so a placeholder has the box of its content.

const SIDE_WIDTH = 'calc(var(--spacing) * 95)';
/** The panes keep a usable height under the figures of a phone or a low window; the page then scrolls. */
const PANE_HEIGHT = 'calc(var(--spacing) * 120)';
const PANE_ROW = { gridRow: 2 };
const INSET = 'px-4 sm:px-6 md:px-8 2xl:px-10';

export function ListPanesPage({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <PageShell pattern="list-page">
      <PageHeader pattern="list-page" title={title} />
      {children}
    </PageShell>
  );
}

/** A title whose words change while the page is open. `room`, the longest of them, sets its height unseen. */
export function ListPanesTitle({ room, children }: { room: string; children: string }) {
  return (
    <span className="grid grid-cols-1 items-center">
      <span className="col-start-1 row-start-1">{children}</span>
      <span aria-hidden="true" className="invisible col-start-1 row-start-1">
        {room}
      </span>
    </span>
  );
}

/** The same page without panes, for a person whose organization is not resolved. */
export function ListPanesPlain({ children }: { children: ReactNode }) {
  return (
    <PageBody>
      <div className="grid gap-6">{children}</div>
    </PageBody>
  );
}

/**
 * The figures stand above both panes. Where the page is wide they stand above the result alone, so the side list
 * starts at the top.
 */
export function ListPanes({
  figures,
  tabs,
  shown,
  result,
  side,
  sideLabel,
}: {
  figures?: ReactNode;
  tabs: ReactElement;
  /** The pane that shows below `xl`. */
  shown: 'result' | 'side';
  result: ReactNode;
  side: ReactNode;
  sideLabel: string;
}) {
  const minHeight = figures ? PANE_HEIGHT : 0;
  const grid = {
    gridTemplateColumns: `minmax(0, 1fr) ${SIDE_WIDTH}`,
    gridTemplateRows: `auto minmax(${minHeight}, 1fr)`,
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageBody className="p-0 pb-0 sm:p-0 sm:pb-0">
        <div className="flex h-full flex-col xl:grid" style={grid}>
          <div className="contents min-w-0 flex-col 2xl:flex" style={PANE_ROW}>
            {figures && (
              <div
                data-pattern-region="figures"
                className={cn(INSET, 'pt-2 pb-4')}
                style={{ gridColumn: '1 / -1' }}
              >
                {figures}
              </div>
            )}
            {/* The rendered audit opens a narrow-only switch at the phone's width (surface-audit.ts). */}
            <div data-pattern-region="tabs" data-narrow-only="" className={cn(INSET, 'xl:hidden')}>
              {tabs}
            </div>
            <div
              data-pattern-region="results"
              className={cn('min-w-0 flex-1 shrink-0 flex-col', shown === 'side' ? 'hidden xl:flex' : 'flex')}
              style={{ ...PANE_ROW, minHeight }}
            >
              {result}
            </div>
          </div>
          <aside
            aria-label={sideLabel}
            data-pattern-region="detail"
            className={cn('relative min-h-0 min-w-0', shown === 'result' && 'hidden xl:block')}
            // Under figures a phone leaves no usable height, so the list takes its own and the page scrolls.
            style={{ ...PANE_ROW, flexShrink: figures ? 0 : 1 }}
          >
            <div aria-hidden="true" className="absolute inset-y-0 left-0 hidden border-l xl:block" />
            <div
              className="grid h-full gap-6 overflow-x-hidden overflow-y-auto p-4 sm:p-6"
              style={{ alignContent: 'start' }}
            >
              {side}
            </div>
          </aside>
        </div>
      </PageBody>
    </div>
  );
}

/** Several groups of one section, below each other. */
export function SideGroups({ children }: { children: ReactNode }) {
  return <div className="grid gap-5">{children}</div>;
}

/** What a pane shows when its own code could not load. */
export function ListPaneFailure({ children }: { children: ReactNode }) {
  return <div className="p-4 sm:p-6">{children}</div>;
}

/** The rows bring the inset of their hover. It hangs over, so their text stands under the title. */
function SideRows({ children }: { children: ReactNode }) {
  return (
    <div className="divide-y" style={{ marginInline: 'calc(var(--spacing) * -4)' }}>
      {children}
    </div>
  );
}

/** A row of the side list, as wide as a task's: a link, or its placeholder. */
export function SideRow({ skeleton = false, children }: { skeleton?: boolean; children: ReactNode }) {
  return (
    <ListRow asChild={!skeleton} interactive skeleton={skeleton} variant="plain">
      {children}
    </ListRow>
  );
}

/** Mirrors a group: its heading with the way to the rest over plain rows of two lines. */
export function SideGroupSkeleton({ rows }: { rows: readonly number[] }) {
  return (
    <div aria-hidden="true">
      <div className="flex h-8 items-center justify-between gap-2">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="h-4 w-28" />
      </div>
      <SideRows>
        {rows.map((row) => (
          <SideRow key={row} skeleton>
            <div className="flex h-5 items-center">
              <Skeleton className="h-4 w-48 max-w-full" />
            </div>
            <div className="flex h-4 items-center">
              <Skeleton className="h-3 w-64 max-w-full" />
            </div>
          </SideRow>
        ))}
      </SideRows>
    </div>
  );
}

/** A group inside a section of the side list: what it holds, how many, why it is here and where the rest is. */
export function SideGroup({
  icon,
  title,
  count,
  note,
  more,
  testId,
  children,
}: {
  icon: ReactNode;
  title: string;
  count: number;
  note?: string | undefined;
  more?: ReactNode;
  testId: string;
  children: ReactNode;
}) {
  return (
    <div data-testid={testId} className="min-w-0">
      <div className="flex items-center justify-between gap-2">
        <SectionTitle fact icon={<span className="shrink-0">{icon}</span>}>
          <span>
            {title} <span className="tabular-nums">({count})</span>
          </span>
        </SectionTitle>
        {more}
      </div>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      <SideRows>{children}</SideRows>
    </div>
  );
}
