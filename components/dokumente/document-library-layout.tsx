import type { ComponentProps, ReactNode } from 'react';

import { ListDropSurface } from '@/components/shared/list-drop-surface';
import { Card } from '@/components/ui/card';

// What the document library and its skeleton both render around the data.

/** The library's area, which also takes dropped files. */
export function DocumentLibraryFrame({
  over = false,
  ...props
}: Omit<ComponentProps<typeof ListDropSurface>, 'over' | 'className'> & { over?: boolean }) {
  return (
    <ListDropSurface over={over} className="flex min-h-[calc(100dvh-3rem)] flex-col gap-4 p-2" {...props} />
  );
}

/** The toolbar card: the views, then the search with the filter button. */
export function DocumentLibraryToolbarCard({
  viewSwitch,
  search,
  actions,
  children,
}: {
  viewSwitch: ReactNode;
  search: ReactNode;
  actions: ReactNode;
  /** The open filter panel. */
  children?: ReactNode;
}) {
  return (
    <Card className="gap-3 p-3">
      {viewSwitch}
      <div className="flex flex-col gap-2 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1">{search}</div>
        {actions}
      </div>
      {children}
    </Card>
  );
}

/** The views on one side, the trash on the other; below `xl` the trash takes its own line. */
export function DocumentLibraryViewRow({ views, trash }: { views: ReactNode; trash: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
      <div className="flex flex-wrap gap-2">{views}</div>
      <div className="flex flex-wrap gap-2">{trash}</div>
    </div>
  );
}

export const BREADCRUMB_ROW_CLASS = 'flex flex-wrap items-center gap-1 text-sm text-muted-foreground';
export const BREADCRUMB_CLASS = 'rounded-sm border border-transparent px-2 py-1';
