'use client';

import { useEffect, useState } from 'react';

import { pagePastTheEnd } from '@/components/shared/list-pagination';
import { lastListPage } from '@/lib/ui/list-pagination';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useGroupRead } from '@/hooks/use-group-read';
import { useBanner } from '@/components/ui/banner';
import type { ActionFailure } from '@/lib/action-result';
import type { SubmissionChannel } from './submission-channel';

/**
 * The page a list shows, held above the results that its key remounts, so the count, the pager and
 * the preview beside them follow each live read. `null` is a first read that failed.
 */
export function useCommittedPage<Page>(key: string, initialPage: Page | null) {
  // Server data seeds a query only until its reader mounts. A failed route refresh can mark
  // the view stale, but only that reader may replace its rows or make them actionable again.
  const failed = initialPage === null;
  const seeded = { key, seed: initialPage, result: initialPage, refused: false };
  const [live, setLive] = useState(seeded);
  // After a refusal only a page the server renders later may show.
  const changed = live.key !== key || (live.refused && !failed && live.seed !== initialPage);
  const refused = live.refused && !changed;
  const { shown, stale } = useGroupRead(changed ? initialPage : live.result, key);
  const page = refused ? null : shown;
  if (changed || (page === null && !failed && !refused)) setLive(seeded);
  else if (live.seed !== initialPage)
    setLive({ ...live, seed: initialPage, result: failed ? null : live.result });
  return {
    page,
    stale,
    commitPage(result: Page | null) {
      setLive((current) => (current.key === key ? { ...current, result } : current));
    },
    /** A read refused for lack of access takes the rows with it, where a failed one keeps them stale. */
    discardPage() {
      setLive((current) => (current.key === key ? { ...current, result: null, refused: true } : current));
    },
  };
}

/** A list with one page of rows: its committed page, its pager and the filters ahead of the URL. */
export function useServiceList<Page extends { total: number }, Query extends { page: number }>(
  key: string,
  initialPage: Page | null,
  query: Query,
  label: string,
) {
  const { busy, navigate } = useListNavigation();
  // Only edits override the current URL. Paging after a history change has no pending edit.
  const [pending, setFilters] = useState<Query | null>(null);
  if (!busy && pending !== null) setFilters(null);

  const { page, stale, commitPage } = useCommittedPage(key, initialPage);
  const onPageChange = (next: number) => navigate({ page: next });
  const pastEnd =
    page && query.page > lastListPage(page.total) ? pagePastTheEnd(() => onPageChange(1)) : null;
  const pagination =
    page && !pastEnd ? { label, page: query.page, total: page.total, busy, onPageChange } : undefined;
  return {
    filters: pending ?? query,
    setFilters,
    navigate,
    page,
    stale,
    pastEnd,
    pagination,
    commitPage,
  };
}

type CreateSubmission<Draft> = {
  draft: Draft;
  result: Promise<{ success: true } | (ActionFailure & { message: string })>;
};

/** The records on their way to the server, until the list holds them. */
export function usePendingCreates<Draft extends { id: string }>(
  submissions: Pick<SubmissionChannel<CreateSubmission<Draft>>, 'subscribe'>,
  rows: readonly { id: string }[],
  { refresh, invalidate }: { refresh: () => Promise<void>; invalidate: () => void },
): Draft[] {
  const { showBanner } = useBanner();
  const [pendingCreates, setPendingCreates] = useState<Draft[]>([]);
  useEffect(
    () =>
      submissions.subscribe(({ draft, result }) => {
        invalidate();
        setPendingCreates((current) => [...current, draft]);
        void result
          .then(async (outcome) => {
            if (outcome.success) await refresh();
            else showBanner({ variant: 'error', message: outcome.message });
          })
          .finally(() => setPendingCreates((current) => current.filter((item) => item.id !== draft.id)));
      }),
    [submissions, invalidate, refresh, showBanner],
  );
  // A Realtime read that arrives before the settle read drops the placeholder by id.
  return pendingCreates.filter((draft) => !rows.some((item) => item.id === draft.id));
}
