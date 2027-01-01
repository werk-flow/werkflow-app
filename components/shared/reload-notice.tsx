import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';

/** A newer version is on the page while own input waits: the sentence names what changed. */
export function ReloadNotice({ children, onReload }: { children: ReactNode; onReload: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 text-sm">
      <TriangleAlert className="size-4 shrink-0 text-warning-text" />
      <p className="min-w-56 flex-1">{children}</p>
      <Button type="button" variant="outline" onClick={onReload}>
        Neu laden
      </Button>
    </div>
  );
}
