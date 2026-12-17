import type { ReactElement, ReactNode } from 'react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { KindIcon } from '@/components/ui/kind-icon';

/** The „Bereitschaft jetzt“ card. The card and its placeholder share it, so both have its heading. */
export function OnCallNowFrame({ children }: { children: ReactNode }): ReactElement {
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex min-w-0 items-center gap-3">
          <KindIcon kind="onCall" />
          <div className="min-w-0">
            <CardTitle className="text-lg">Bereitschaft jetzt</CardTitle>
            <CardDescription>Wer außerhalb der Arbeitszeit erreichbar ist.</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}
