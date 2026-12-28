'use client';

import { useEffect, useState } from 'react';

import { useGroupRead } from '@/hooks/use-group-read';
import { useBanner } from '@/components/ui/banner';
import type { ActionFailure } from '@/lib/action-result';
import type { SubmissionChannel } from './submission-channel';

/**
 * The page a list shows, held above the results that its key remounts, so the count, the pager and
 * the preview beside them follow each live read. `null` is a first read that failed.
 */
export function useCommittedPage<Page>(key: string, initialPage: Page | null) {
  // A new server response supersedes a live read of the previous one, even on the same URL.
  const [live, setLive] = useState({ key, source: initialPage, result: initialPage });
  const changed = live.key !== key || live.source !== initialPage;
  if (changed) setLive({ key, source: initialPage, result: initialPage });
  const { shown: page, stale } = useGroupRead(changed ? initialPage : live.result, key);
  return {
    page,
    stale,
    commitPage(result: Page | null) {
      setLive((current) =>
        current.key === key && current.source === initialPage ? { ...current, result } : current,
      );
    },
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
