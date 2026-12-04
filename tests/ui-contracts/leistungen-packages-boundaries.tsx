import { useState } from 'react';
import { PackagesContent } from '@/components/angebote/leistungspakete/leistungspakete-content';
import { PageActionProvider } from '@/components/shared/page-action';
import { Button } from '@/components/ui/button';
import type { PackageListEntry } from '@/lib/price-catalog/packages';

const original: PackageListEntry = {
  id: '38870000-0000-4000-8000-000000000001',
  name: 'Wartung',
  version: 1,
  archived: false,
  lines: [
    {
      kind: 'free',
      entryId: null,
      number: null,
      name: 'Reinigung',
      description: '',
      unit: 'hour',
      quantity: '1',
      unitPriceCents: 100,
      taxRateBasisPoints: 1900,
      archived: false,
    },
  ],
};

export function PackagesContractFixture() {
  const [entries, setEntries] = useState([original]);
  return (
    <main>
      <h1>Komponentenverträge</h1>
      <PageActionProvider>
        <Button onClick={() => setEntries([{ ...original }])}>Alten Stand lesen</Button>
        <Button onClick={() => setEntries([{ ...original, name: 'Neue Wartung', version: 2 }])}>
          Gespeicherten Stand lesen
        </Button>
        <Button onClick={() => setEntries([])}>Archivierten Stand lesen</Button>
        <PackagesContent
          entries={entries}
          total={entries.length}
          hasAnyPackage
          query={{ search: '', view: 'aktiv', page: 1 }}
        />
      </PageActionProvider>
    </main>
  );
}
