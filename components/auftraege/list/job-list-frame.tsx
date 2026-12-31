import type { ComponentProps, ReactNode, ReactElement } from 'react';
import { Building2, Calendar, Layers, Users } from 'lucide-react';

import { RegionContent, type RegionState } from '@/components/shared/section';
import type { AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import { AuftraegeTableSkeleton } from './unified-auftraege-table-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { ListContentFrame } from '@/components/shared/list-page-frame';
import { PAGE_TAB } from '@/components/ui/page-tab-classes';
import { PageTabLabel } from '@/components/ui/page-tab-label';
import { PlainButton } from '@/components/ui/plain-button';
import { UNIFIED_STATUS_LABELS } from '@/lib/work-lifecycle/status-labels';
import { cn } from '@/lib/utils';
import type { AuftraegeActiveStatusFilter } from './auftraege-list-filters';

// What the active list and its skeleton share. A module of its own: the app shell's org-switch overlay
// draws the skeleton on every page, without the filters' pickers.

export const JOB_LIST_FILTERS = {
  worker: { label: 'Monteur', icon: Users },
  date: { label: 'Termin', icon: Calendar },
  customer: { label: 'Kunde', icon: Building2 },
  type: { label: 'Typ', icon: Layers },
};

export const JOB_SEARCH_PLACEHOLDER = 'Titel, Nummer, Kunde, Ort …';
export const JOB_LIST_REFRESH = 'Tabelle aktualisieren';

/** Stands after the last status tab and opens the separate Parkplatz list; a phone has the list below only. */
export function ParkedJump({
  count,
  onJump,
}: { count: number; onJump: () => void } | { count: 0; onJump?: never }) {
  return (
    <div className="flex min-w-0 shrink-0 grow-999 border-b sm:pl-5">
      {count > 0 && (
        <PlainButton
          onClick={onJump}
          className={cn(PAGE_TAB, 'h-9.5 text-muted-foreground hover:text-foreground max-sm:hidden')}
        >
          <PageTabLabel label={UNIFIED_STATUS_LABELS.parked} count={count} />
        </PlainButton>
      )}
    </div>
  );
}

/** Saved column choices survive a failed read. Sorting needs rows, retry does not. */
export function failedJobListResults(officeColumns: AuftraegeColumnId[] | null): RegionState {
  const failure: RegionState = { kind: 'failed', message: 'Aufträge konnten nicht geladen werden' };
  if (!officeColumns) return failure;
  return {
    kind: 'ready',
    content: (
      <div className="@container">
        <AuftraegeTableSkeleton standalone count={0} visibleColumns={officeColumns} showActions />
        {/* Shown once, by the same pair of classes as the rows it stands for. */}
        <div className="@3xl:hidden">
          <RegionContent state={failure} />
        </div>
        <div className="hidden border-b px-3 py-2 @3xl:block">
          <RegionContent state={failure} />
        </div>
      </div>
    ),
  };
}

type Content = ComponentProps<typeof ListContentFrame<AuftraegeActiveStatusFilter>>;

/** The heading names the active section. Refresh shares the page summary on phones. */
export function ActiveJobListFrame({
  titleId,
  title,
  counts,
  tabs,
  search,
  figures,
  detail,
  ...content
}: Pick<Content, 'jump' | 'phoneFilter' | 'filters' | 'chips' | 'results' | 'pagination'> & {
  /** Names the section by its title; the skeleton is no region yet. */
  titleId?: string;
  title?: ReactNode;
  figures?: ReactElement | undefined;
  detail?: ReactElement | undefined;
  counts?: Record<AuftraegeActiveStatusFilter, number>;
  tabs:
    | { loading: true }
    | { value: AuftraegeActiveStatusFilter; onChange: (value: AuftraegeActiveStatusFilter) => void };
  search: { loading: true } | { value: string; onChange: (value: string) => void };
}) {
  return (
    <section aria-labelledby={titleId}>
      {/* Stands while loading too, so both views have the same regions. */}
      <div className="sr-only">{title}</div>
      <ListContentFrame<AuftraegeActiveStatusFilter>
        tabs={{
          label: 'Status',
          items: [
            { value: 'alle', label: 'Alle', ...(counts && { count: counts.alle }), hidePhoneCount: true },
            {
              value: 'not_started',
              label: UNIFIED_STATUS_LABELS.not_started,
              ...(counts && { count: counts.not_started }),
              hidePhoneCount: true,
              phoneLast: true,
            },
            {
              value: 'in_progress',
              label: UNIFIED_STATUS_LABELS.in_progress,
              ...(counts && { count: counts.in_progress }),
              hidePhoneCount: true,
            },
            {
              value: 'interrupted',
              label: UNIFIED_STATUS_LABELS.interrupted,
              ...(counts && { count: counts.interrupted }),
              hidePhoneCount: true,
            },
          ],
          ...('loading' in tabs ? { loading: true as const, reserveCountGap: true } : tabs),
        }}
        search={{
          label: 'Aufträge durchsuchen',
          placeholder: JOB_SEARCH_PLACEHOLDER,
          refresh: JOB_LIST_REFRESH,
          ...search,
        }}
        {...content}
        {...(figures && { figures })}
        {...(detail && { detail: <div className="sm:min-h-75">{detail}</div> })}
      />
    </section>
  );
}

export function JobListSections({
  children,
  onIntent,
}: {
  children: ReactNode;
  onIntent: (() => void) | undefined;
}) {
  return (
    <div className="space-y-6" onPointerMove={onIntent} onFocus={onIntent}>
      {children}
    </div>
  );
}

export function JobListSummary({
  total,
  running,
  undated,
}: {
  total: string;
  running: number;
  undated?: number | undefined;
}) {
  return (
    <>
      {total}
      <span className="hidden md:inline">
        {undated !== undefined && ` · ${undated} ohne Termin`} · {running} in Ausführung
      </span>
    </>
  );
}

export function JobListSummarySkeleton() {
  return <Skeleton className="h-5 w-24" />;
}

export function JobPreviewFacts({ children }: { children: ReactNode }) {
  return <div className="mt-1 grid gap-2.5 empty:hidden">{children}</div>;
}

export function JobPreviewFactsSkeleton() {
  return (
    <JobPreviewFacts>
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-32" />
    </JobPreviewFacts>
  );
}
