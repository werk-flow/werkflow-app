import { useState } from 'react';
import { IdsShopDialog } from '@/components/inventar/ids-shop-dialog';
import { Button } from '@/components/ui/button';
import { IDS_SHOP_JOB_ID, IDS_SHOP_LOCATION_ID } from './ids-shop-boundaries';

// The shop dialog as an Auftrag's material section opens it (its target fixed)
// and as „Bestellungen“ does (the target chosen), over ./ids-shop-boundaries.tsx.

const LOCATIONS = [{ id: IDS_SHOP_LOCATION_ID, name: 'Hauptlager', isActive: true }];

export function IdsShopContractFixture(): React.JSX.Element {
  const [opened, setOpened] = useState<'job' | 'orders' | null>(null);
  const setOpen = (open: boolean) => {
    if (!open) setOpened(null);
  };
  return (
    <main className="space-y-4 p-4">
      <h1>Komponentenverträge</h1>
      <Button onClick={() => setOpened('job')}>Shop für den Auftrag</Button>
      <Button onClick={() => setOpened('orders')}>Shop aus Bestellungen</Button>
      <IdsShopDialog
        open={opened === 'job'}
        onOpenChange={setOpen}
        target={{ kind: 'job', id: IDS_SHOP_JOB_ID }}
      />
      <IdsShopDialog open={opened === 'orders'} onOpenChange={setOpen} locations={LOCATIONS} />
    </main>
  );
}
