'use client';

import { createContext, useContext, type ReactElement, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';

export const LifecycleFailure = createContext<ReactElement | null>(null);

export function LifecycleSubmit({ pending, children }: { pending: boolean; children: ReactNode }) {
  const failure = useContext(LifecycleFailure);
  const readOnly = failure !== null;
  return (
    <>
      {failure}
      <Button pending={pending} type="submit" disabled={pending || readOnly}>
        {children}
      </Button>
    </>
  );
}
