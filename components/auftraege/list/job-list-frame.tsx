import type { ComponentProps, ReactNode, ReactElement } from 'react';
import { Building2, Calendar, Layers, Users } from 'lucide-react';

import { Skeleton } from '@/components/ui/skeleton';
import { ListContentFrame } from '@/components/shared/list-page-frame';
import { PAGE_TAB } from '@/components/ui/page-tab-classes';
import { PageTabLabel } from '@/components/ui/page-tab-label';
import { PlainButton } from '@/components/ui/plain-button';
import { UNIFIED_STATUS_LABELS } from '@/lib/jobs/unified-list';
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

type Content = ComponentProps<typeof ListContentFrame<AuftraegeActiveStatusFilter>>;

/** The active list: on a phone its title with the refresh, then the status tabs, search, filters and entries. */
export function ActiveJobListFrame({
  titleId,
  title,
  refresh,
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
  /** The phone's refresh. From the tablet on it stands beside the search. */
  refresh?: ReactNode;
  counts?: Record<AuftraegeActiveStatusFilter, number>;
  tabs:
    | { loading: true }
    | { value: AuftraegeActiveStatusFilter; onChange: (value: AuftraegeActiveStatusFilter) => void };
  search: { loading: true } | { value: string; onChange: (value: string) => void };
}) {
  return (
    <section aria-labelledby={titleId}>
      {(title || refresh) && (
        <div className={figures ? 'sr-only' : 'mb-3 flex items-center justify-between gap-2 md:sr-only'}>
          {title ?? <Skeleton className="h-6 w-64 max-w-full" />}
          {!figures && <div className="md:hidden">{refresh}</div>}
        </div>
      )}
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
          ...('loading' in tabs ? { loading: true as const, reserveCountGap: Boolean(figures) } : tabs),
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

export function JobListSummary({ total, running }: { total: string; running: number }) {
  return (
    <>
      {total}
      <span className="hidden md:inline"> · {running} in Ausführung</span>
    </>
  );
}

export function JobListSummarySkeleton() {
  return <Skeleton className="h-5 w-24" />;
}
