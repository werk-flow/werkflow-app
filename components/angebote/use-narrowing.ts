import { useState } from 'react';

import { useListNavigation } from '@/hooks/use-list-navigation';

/**
 * A list's search and filters: the URL owns them, and a change shows in its first frame. `urlOf` names
 * the parameters of one state; every change starts at the first page.
 */
export function useNarrowing<Query extends object>(
  query: Query,
  urlOf: (next: Query) => Record<string, string | null>,
) {
  const navigation = useListNavigation();
  // The typed text and the chosen filters stay ahead of the URL while the read is under way.
  const [requested, setRequested] = useState(query);
  const shown = navigation.busy ? requested : query;
  function narrow(change: Partial<Query>, delay = 0): void {
    const next = { ...shown, ...change };
    setRequested(next);
    navigation.navigate({ ...urlOf(next), page: 1 }, delay);
  }
  return { navigation, shown, narrow };
}
