'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { usePendingTask } from '@/hooks/use-server-action';
import { WorkLifecycleRemoteUpdateHint } from './work-lifecycle-card-sections';
import type { WorkLifecycleCardDialogsProps } from './work-lifecycle-card-dialogs';

export const LifecycleDialogRead = createContext<
  Pick<WorkLifecycleCardDialogsProps, 'failure' | 'remoteUpdate'>
>({
  failure: null,
  remoteUpdate: null,
});

export function LifecycleSubmit({ pending, children }: { pending: boolean; children: ReactNode }) {
  const { failure, remoteUpdate } = useContext(LifecycleDialogRead);
  const refresh = usePendingTask();
  const readOnly = failure !== null;
  return (
    <>
      {failure}
      {!failure && (remoteUpdate || refresh.isPending) && (
        <WorkLifecycleRemoteUpdateHint
          pending={pending}
          refreshing={refresh.isPending}
          onRefresh={() => {
            if (remoteUpdate) void refresh.run(remoteUpdate);
          }}
        />
      )}
      <Button pending={pending} type="submit" disabled={pending || readOnly || refresh.isPending}>
        {children}
      </Button>
    </>
  );
}
