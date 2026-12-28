import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** The time now, new at each full `stepMs` and the moment the app comes back. */
export function useNow(stepMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let next: ReturnType<typeof setTimeout>;
    const tick = (): void => {
      clearTimeout(next);
      setNow(new Date());
      next = setTimeout(tick, stepMs - (Date.now() % stepMs));
    };
    tick();
    // A phone holds the app's timers back while it is away.
    const returns = AppState.addEventListener('change', (state) => state === 'active' && tick());
    return () => {
      clearTimeout(next);
      returns.remove();
    };
  }, [stepMs]);
  return now;
}
