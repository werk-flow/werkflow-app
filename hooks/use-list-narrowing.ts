'use client';

import { useState } from 'react';

import { useListNavigation } from '@/hooks/use-list-navigation';
import type { ClientListQuery } from '@/lib/ui/client-list-query';

type Narrowing<Status extends string> = Omit<ClientListQuery<Status>, 'page'>;

/** A list's search, status and customer: the URL owns them, and a change shows in its first frame. */
export function useListNarrowing<Status extends string>(query: Narrowing<Status>) {
  const navigation = useListNavigation();
  // The typed text and the chosen filters stay ahead of the URL while the read is under way.
  const [requested, setRequested] = useState(query);
  const shown = navigation.busy ? requested : query;
  function narrow(change: Partial<Narrowing<Status>>, delay = 0): void {
    const next = { ...shown, ...change };
    setRequested(next);
    navigation.navigate({ q: next.search, status: next.status, kunde: next.clientId, page: 1 }, delay);
  }
  function turnPage(page: number): void {
    setRequested(query);
    navigation.navigate({ page });
  }
  return { busy: navigation.busy, shown, narrow, turnPage };
}
