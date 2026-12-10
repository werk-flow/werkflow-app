import { useState } from 'react';
import { OmdRefreshDialog } from '@/components/inventar/omd-refresh-dialog';
import { Button } from '@/components/ui/button';

// The bulk OMD refresh dialog over the stand-ins of ./omd-boundaries.ts and
// ./wholesaler-import-boundaries.tsx, for one made-up wholesaler.

const SUPPLIERS = [{ id: 'nordrohr', name: 'Großhandel Nordrohr' }];

export function OmdRefreshContractFixture(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <main className="space-y-4 p-4">
      <h1>Komponentenverträge</h1>
      <Button onClick={() => setOpen(true)}>Preise vom Großhandel holen</Button>
      <OmdRefreshDialog open={open} onOpenChange={setOpen} suppliers={SUPPLIERS} />
    </main>
  );
}
