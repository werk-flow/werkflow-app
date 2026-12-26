'use client';

import { useState } from 'react';

import type { RequestDetailData, RequestDetailRead } from './request-detail-content';

/** What a refresh failed to renew: the request itself, or only regions that can fail alone. */
export type FailedRefresh = 'request' | 'region' | null;
type LastRead = {
  data: RequestDetailData | null;
  failedRefresh: FailedRefresh;
  /** The documents on screen come from an earlier read. */
  documentsOutdated: boolean;
};

/**
 * The read's own data, with the last documents and history where that read
 * failed. The matching customers are never kept: they belong to the caller of
 * their own read, and the caller may have changed since.
 */
function withLastAnswers({ requestId, data }: RequestDetailRead, last: RequestDetailData | null): LastRead {
  // Another request is a new page: it never shows the previous one.
  const known = last?.request.id === requestId ? last : null;
  if (!data) return { data: known, failedRefresh: known && 'request', documentsOutdated: known !== null };
  if (!known) return { data, failedRefresh: null, documentsOutdated: false };
  const documentsOutdated = !data.documents && known.documents !== null;
  const eventsOutdated = !data.events && known.events !== null;
  return {
    data: {
      ...data,
      documents: data.documents ?? known.documents,
      events: data.events ?? known.events,
    },
    failedRefresh: documentsOutdated || eventsOutdated ? 'region' : null,
    documentsOutdated,
  };
}

/**
 * The request as the page last read it. A live refresh can land while a dialog
 * is open; when it fails, the page keeps what it showed, so neither the dialog
 * nor its typed input is lost. Derived during render, never in an effect.
 */
export function useLastRequestRead(read: RequestDetailRead): LastRead {
  const [shown, setShown] = useState(() => ({ read, last: withLastAnswers(read, null) }));
  if (shown.read === read) return shown.last;
  const next = { read, last: withLastAnswers(read, shown.last.data) };
  setShown(next);
  return next.last;
}
