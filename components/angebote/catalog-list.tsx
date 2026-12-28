'use client';

import { useLayoutEffect, useRef, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { Undo2 } from 'lucide-react';
import { useBanner } from '@/components/ui/banner';
import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListPage, ListPagePager } from '@/components/shared/list-page';
import { ListContentFrame } from '@/components/shared/list-page-frame';
import { PageActionUnavailable } from '@/components/shared/page-action';
import type { RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';
import type { useListNavigation } from '@/hooks/use-list-navigation';
import type { LeistungListQuery } from '@/lib/price-catalog/list-page';
import { AngeboteNav } from './angebote-nav';
import type { CatalogCopy } from './angebote-subpages';
import { CatalogIntro } from './catalog-intro';

// The page keys the organization. The preview and the last good read share the query.
export function useCatalogRead<T extends { entries: readonly { id: string }[] }>(
  read: T | null,
  query: LeistungListQuery,
  editing: { id: string } | undefined,
) {
  const scope = JSON.stringify(query);
  const { shown: page, stale } = useGroupRead(read, scope);
  // A successful retry can still lack the open record, for example after another session archived it.
  const missing = editing && !read?.entries.some((entry) => entry.id === editing.id);
  const retryStale =
    stale.stale || missing
      ? async () => {
          await stale.onRetry();
        }
      : undefined;
  return { scope, page, stale, retryStale };
}

// Undo lives in the banner, outside StaleRegion. Keep the confirmation when the read fails,
// including when the archive answer arrives after the failure.
export function useCatalogBanners(current: boolean) {
  const { showBanner, showBannerHandle } = useBanner();
  type Undo = { dropAction?: () => void };
  const undo = useRef<Undo | null>(null);
  useLayoutEffect(() => {
    if (!current) return;
    const active: Undo = {};
    undo.current = active;
    return () => {
      active.dropAction?.();
      undo.current = null;
    };
  }, [current]);

  function showArchive(name: string, archived: boolean, onAction: () => void) {
    const message = archived ? `„${name}“ archiviert.` : `„${name}“ wiederhergestellt.`;
    if (!undo.current) {
      showBanner({ variant: 'success', message });
      return;
    }
    undo.current.dropAction = showBannerHandle({
      variant: 'success',
      message,
      actionLabel: 'Rückgängig',
      actionIcon: <Undo2 size={16} />,
      onAction,
    }).dropAction;
  }
  return { showBanner, showArchive };
}

/** Keep the dialog outside the inert list so a failed refresh can be retried without losing edits. */
export function CatalogList({
  copy,
  noun,
  total,
  page,
  navigation,
  search,
  onSearchChange,
  filters,
  results,
  detail,
  stale,
  children,
}: {
  copy: CatalogCopy;
  noun: string;
  total: number | null;
  page: number;
  navigation: ReturnType<typeof useListNavigation>;
  search: string;
  onSearchChange: (value: string) => void;
  filters: ComponentProps<typeof ListFilters>['filters'];
  results: RegionState;
  detail: ReactElement | undefined;
  stale: ReturnType<typeof useGroupRead>['stale'];
  children: ReactNode;
}) {
  const count = total !== null && `${total} ${total === 1 ? noun : copy.title}`;
  const tools = { ...copy.search, value: search, onChange: onSearchChange };
  const sheet = <ListFilterSheet filters={filters} />;
  const buttons = <ListFilters filters={filters} />;
  const chips = <ListFilterChips filters={filters} />;
  const pagination = total !== null && (
    <ListPagePager
      label={copy.title}
      page={page}
      total={total}
      busy={navigation.busy}
      onPageChange={(next) => navigation.navigate({ page: next })}
    />
  );
  return (
    <ListPage
      title={copy.title}
      nav={<AngeboteNav />}
      summary={count}
      phoneSummary={count}
      phoneRefresh={{ label: copy.search.refresh }}
      primary={{ kind: 'create', ...copy.primary }}
    >
      <CatalogIntro>{copy.description}</CatalogIntro>
      {(total === null || stale.stale) && <PageActionUnavailable />}
      {/* Menus and filters render outside the inert region. Dismiss them when a refresh fails. */}
      <StaleRegion key={stale.stale ? 'stale' : 'current'} stale={stale.stale} onRetry={stale.onRetry}>
        {detail ? (
          <ListContentFrame
            search={tools}
            phoneFilter={sheet}
            filters={buttons}
            chips={chips}
            results={results}
            detail={detail}
            pagination={pagination}
          />
        ) : (
          <ListContentFrame
            search={tools}
            phoneFilter={sheet}
            filters={buttons}
            chips={chips}
            results={results}
            pagination={pagination}
          />
        )}
      </StaleRegion>
      {children}
    </ListPage>
  );
}
