import { useEffect, useState } from 'react';

type Source<T> = Promise<T | null> | null | undefined;
export type SettledRead<T> = { source: Source<T>; answer: T | null };

/** The answer of the current read: null while it runs and after it failed. */
export function useSettledRead<T>(source: Source<T>): SettledRead<T> {
  const [settled, setSettled] = useState<SettledRead<T> | null>(null);
  useEffect(() => {
    let current = true;
    void source?.then((answer) => {
      if (current) setSettled({ source, answer });
    });
    return () => {
      current = false;
    };
  }, [source]);
  return { source, answer: settled && settled.source === source ? settled.answer : null };
}
