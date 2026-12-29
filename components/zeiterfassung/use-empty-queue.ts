import { useLayoutEffect } from 'react';

/** Only a successful read can clear a queue. Withdraw its report when the role loses that section. */
export function useEmptyQueue(empty: boolean, report?: (empty: boolean) => void) {
  useLayoutEffect(() => {
    if (!empty || !report) return;
    report(true);
    return () => report(false);
  }, [empty, report]);
}
