'use client';

import { useState } from 'react';

import type { RequestDetailData, RequestDetailRead } from './request-detail-content';

/** What a refresh failed to renew: the request itself, or only regions that can fail alone. */
export type FailedRefresh = 'request' | 'region' | null;
type LastRead = { data: RequestDetailData | null; failedRefresh: FailedRefresh };

const REGIONS = ['documents', 'events', 'callerMatches', 'billingParties'] as const;

/** The read's own data, with the last answer in every region whose read failed this time. */
function withLastAnswers({ requestId, data }: RequestDetailRead, last: RequestDetailData | null): LastRead {
  // Another request is a new page: it never shows the previous one.
  const known = last?.request.id === requestId ? last : null;
  if (!data) return { data: known, failedRefresh: known && 'request' };
  if (!known) return { data, failedRefresh: null };
  return {
    data: {
      ...data,
      documents: data.documents ?? known.documents,
      events: data.events ?? known.events,
      callerMatches: data.callerMatches ?? known.callerMatches,
      billingParties: data.billingParties ?? known.billingParties,
    },
    failedRefresh: REGIONS.some((region) => !data[region] && known[region]) ? 'region' : null,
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
