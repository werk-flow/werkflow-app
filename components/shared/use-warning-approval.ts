'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * The question a refused save asks before it runs again: `ask` shows the warning and
 * resolves with the approval, or null once the person takes the change back. The warning
 * downloads first (`load`), while the save still shows as running. A failed download rejects,
 * so the caller treats it as a failed save and keeps what was entered: null would read
 * as „taken back“ and drop it.
 */
export function useWarningApproval<Warning, Approval>(
  load: () => Promise<unknown>,
): {
  warning: Warning | null;
  ask: (warning: Warning) => Promise<Approval | null>;
  answer: (approval: Approval | null) => void;
} {
  const [warning, setWarning] = useState<Warning | null>(null);
  const resolverRef = useRef<((approval: Approval | null) => void) | null>(null);

  const ask = useCallback(
    (next: Warning) =>
      new Promise<Approval | null>((resolve, reject) => {
        resolverRef.current?.(null);
        resolverRef.current = resolve;
        load().then(
          () => {
            // A later question, or the page leaving, has answered this one.
            if (resolverRef.current === resolve) setWarning(next);
          },
          (error: unknown) => {
            if (resolverRef.current === resolve) resolverRef.current = null;
            reject(error);
          },
        );
      }),
    [load],
  );

  const answer = useCallback((approval: Approval | null) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setWarning(null);
    resolve?.(approval);
  }, []);

  useEffect(
    () => () => {
      resolverRef.current?.(null);
      resolverRef.current = null;
    },
    [],
  );

  return { warning, ask, answer };
}
