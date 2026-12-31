import { CircleDashed, Layers, MapPin } from 'lucide-react';
import type { ComponentType, ReactElement, ReactNode } from 'react';

import { PageHeaderActions } from '@/components/shared/page-action';
import { ListContentFrame, ListPageSkeleton } from '@/components/shared/list-page-frame';
import {
  ListFilterSheetSkeleton,
  ListFiltersSkeleton,
  type FilterButton,
} from '@/components/shared/list-filter-buttons';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';
import { SERVICE_NAV_ITEMS } from './service-navigation';

// What the lists „Servicefälle“ and „Anlagen“ share with their loading pages. The organization
// switch loads this file without the lists' dialogs.

const TWO_LINE_CELL = (
  <div className="space-y-0.5">
    <Skeleton className="h-4 w-2/3" />
    <Skeleton className="h-3 w-1/2" />
  </div>
);

export const SERVICE_CASE_LIST = {
  failure: 'Servicefälle konnten nicht geladen werden',
  stale: 'Die angezeigten Servicefälle konnten nicht aktualisiert werden.',
  search: {
    label: 'Servicefälle nach Nummer, Kunde, Einsatzort oder Anlage durchsuchen',
    placeholder: 'Nummer, Kunde, Ort …',
  },
  filter: { label: 'Status', icon: CircleDashed, value: 'Offen' },
  phoneMetaHeight: 'h-4',
  columns: [
    { id: 'case', header: 'Servicefall', className: 'w-[36%]', skeleton: TWO_LINE_CELL },
    { id: 'site', header: 'Kunde & Einsatzort', skeleton: TWO_LINE_CELL },
    {
      id: 'urgency',
      header: 'Dringlichkeit',
      className: 'w-32',
      skeleton: <Skeleton className="h-4 w-16" />,
    },
    { id: 'status', header: 'Status', className: 'w-52', skeleton: <Skeleton className="h-5.5 w-21" /> },
  ],
} as const satisfies ServiceList;

export const EQUIPMENT_LIST = {
  failure: 'Anlagen und Geräte konnten nicht geladen werden',
  stale: 'Die angezeigten Anlagendaten konnten nicht aktualisiert werden.',
  search: {
    label: 'Anlagen nach Nummer, Name, Hersteller, Modell, Kunde oder Kennung durchsuchen',
    placeholder: 'Nr., Name, Kunde …',
  },
  filter: { label: 'Kategorie', icon: Layers, value: 'Alle' },
  phoneMetaHeight: 'h-8.5',
  columns: [
    { id: 'equipment', header: 'Anlage', className: 'w-1/3', skeleton: TWO_LINE_CELL },
    { id: 'site', header: 'Kunde & Einsatzort', skeleton: TWO_LINE_CELL },
    { id: 'manufacturer', header: 'Hersteller', className: 'w-1/5', skeleton: TWO_LINE_CELL },
    { id: 'state', header: 'Zustand', className: 'w-56', skeleton: <Skeleton className="h-5.5 w-21" /> },
  ],
} as const satisfies ServiceList;

type ServiceList = {
  search: { label: string; placeholder: string };
  /** The room an entry's lines under the customer take on a phone: an Anlage has two, a case one. */
  phoneMetaHeight: string;
  failure: string;
  stale: string;
  filter: FilterButton;
  columns: readonly SkeletonColumn[];
};

/** Use the same container as Wartung. A sidebar or preview can leave too little room for a table. */
export function ServiceRows({
  columns,
  compact,
  children,
}: {
  columns: ServiceList['columns'];
  compact: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="@container/maintenance">
      <div className="divide-y @3xl/maintenance:hidden">{compact}</div>
      <div className="hidden @3xl/maintenance:block">
        <Table list className="table-fixed">
          <ColumnsTableHeader columns={columns} />
          <TableBody>{children}</TableBody>
        </Table>
      </div>
    </div>
  );
}

/** The organization switch replaces the whole page, including the list layout. */
export function serviceSwitchSkeleton(action: string, List: ComponentType, menu?: ReactElement) {
  return function ServiceSwitchSkeleton() {
    return (
      <ListPageSkeleton
        title="Service"
        nav={<TabStripSkeleton count={SERVICE_NAV_ITEMS.length} />}
        summary={null}
        {...(menu && { menu })}
        primary={{ label: action, docked: true }}
      >
        <List />
      </ListPageSkeleton>
    );
  };
}

export function ServiceListSkeleton({
  list,
  label,
  filters,
}: {
  list: ServiceList;
  /** What screen readers hear while the list loads. */
  label: string;
  filters?: ReactNode;
}) {
  const { search, columns, phoneMetaHeight, filter } = list;
  const cases = list === SERVICE_CASE_LIST;
  return (
    <>
      <ServiceListCountSkeleton />
      <ListContentFrame
        search={{ ...search, loading: true }}
        phoneFilter={<ListFilterSheetSkeleton count={cases ? 1 : 0} />}
        filters={
          <>
            <ListFiltersSkeleton filters={[filter]} />
            {filters}
          </>
        }
        results={{
          kind: 'loading',
          skeleton: (
            <>
              <span role="status" className="sr-only">
                {label}
              </span>
              <ServiceRows
                columns={columns}
                compact={Array.from({ length: 6 }, (_, index) => (
                  <ListResultSkeleton
                    key={index}
                    status={<span className="h-5.5 w-21" />}
                    subtitle=" "
                    meta={<span className={phoneMetaHeight} />}
                  />
                ))}
              >
                <SkeletonRows columns={columns} interactive />
              </ServiceRows>
            </>
          ),
        }}
        detail={<ServicePreviewSkeleton opens meta={cases} facts={cases ? 4 : 5} />}
      />
    </>
  );
}

/** The preview beside a list while the list loads. */
export function ServicePreviewSkeleton({
  opens = false,
  meta,
  facts,
}: {
  /** The record has a page of its own to open. */
  opens?: boolean;
  /** A state stands under the title. */
  meta: boolean;
  facts: number;
}) {
  return (
    <div className="flex flex-col gap-1.5 pt-1 pb-6">
      <div className="mb-1 flex items-center gap-1.5">
        <div className="flex-1">
          <Skeleton className="h-4 w-24" />
        </div>
        {opens && (
          <ButtonSkeleton variant="outline" size="sm">
            <svg />
            Öffnen
          </ButtonSkeleton>
        )}
        <IconButtonSkeleton />
      </div>
      <Skeleton className="h-7 w-2/3" />
      {meta && <Skeleton className="h-5 w-1/3" />}
      <Skeleton className="mt-0.5 mb-1 h-5.5 w-1/2" />
      <div className="grid gap-1 pb-4.5">
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="h-5 w-2/3" />
      </div>
      <PreviewFacts
        facts={Array.from({ length: facts }, (_, index) => ({
          id: String(index),
          label: <Skeleton className="h-5 w-16" />,
          value: <Skeleton className="h-5 w-32" />,
        }))}
      />
    </div>
  );
}

/** How many entries match. The pager adds the range once there is a second page. */
export function ServiceListCount({ total, noun }: { total: number | undefined; noun: string }) {
  if (total === undefined) return null;
  return (
    <PageHeaderActions>
      <span role="status">
        {total} {noun}
      </span>
    </PageHeaderActions>
  );
}

export function ServiceListCountSkeleton() {
  return (
    <PageHeaderActions>
      <Skeleton className="h-5 w-24" />
    </PageHeaderActions>
  );
}

/** A state too long to stand beside the title on a phone takes a line of its own there. */
export function hasLongState(label: string): boolean {
  return label.length > 12;
}

/** The customer over the Einsatzort, each cut to its line with the full text on hover. */
export function CustomerSite({ clientName, siteName }: { clientName: string; siteName: string }) {
  return (
    <div className="min-w-0">
      <div className="truncate" title={clientName}>
        {clientName}
      </div>
      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        <MapPin className="size-3 shrink-0" />
        <span className="truncate" title={siteName}>
          {siteName}
        </span>
      </div>
    </div>
  );
}

/** Where the work is: the customer, the Einsatzort and its address, in full. */
export function PreviewSite(site: { clientName: string; siteName: string; siteAddress: string }) {
  return (
    <div className="grid gap-1 text-action wrap-anywhere">
      <span>{site.clientName}</span>
      <div className="flex gap-2">
        <MapPin className="mt-0.5 size-4 shrink-0" />
        <span>{[site.siteName, site.siteAddress].filter(Boolean).join(', ')}</span>
      </div>
    </div>
  );
}

export function PreviewFacts({
  facts,
}: {
  facts: readonly { id: string; label: ReactNode; value: ReactNode }[];
}) {
  return (
    <dl className="divide-y text-action">
      {facts.map(({ id, label, value }) => (
        <div key={id} className="flex gap-2.5" style={{ paddingBlock: 'calc(var(--spacing) * 2.25)' }}>
          <dt className="w-28 shrink-0 text-muted-foreground wrap-anywhere">{label}</dt>
          <dd className="min-w-0 tabular-nums wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
