import { PackagePageSkeleton } from '@/components/angebote/leistungspakete/leistungspakete-skeleton';
import { useState } from 'react';
import { PackagesContent } from '@/components/angebote/leistungspakete/leistungspakete-content';
import { useSearchParams } from './list-navigation-service-boundaries';
import { parseLeistungListQuery } from '@/lib/price-catalog/list-page';
import { Button } from '@/components/ui/button';
import type { PackageLine, PackageListEntry } from '@/lib/price-catalog/packages';
import { CatalogContext } from './leistungen-boundaries';

const LINE: PackageLine = {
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
};

const original: PackageListEntry = {
  id: '38870000-0000-4000-8000-000000000001',
  name: 'Wartung',
  version: 1,
  archived: false,
  lines: [LINE],
};

const CATALOG_LINE = { ...LINE, unitPriceCents: null, taxRateBasisPoints: null };
const exchange: PackageListEntry = {
  id: '38870000-0000-4000-8000-000000000002',
  name: 'Austausch Gastherme',
  version: 3,
  archived: false,
  lines: [
    {
      ...CATALOG_LINE,
      kind: 'article',
      entryId: '38870000-0000-4000-8000-000000000003',
      number: 'A-7',
      name: 'Brennwertgerät',
      unit: 'piece',
    },
    {
      ...CATALOG_LINE,
      kind: 'leistung',
      entryId: '38870000-0000-4000-8000-000000000004',
      number: 'L-9',
      name: 'Altgerät entsorgen',
      quantity: '2.5',
      archived: true,
    },
    { ...LINE, name: 'Einweisung' },
  ],
};

export function PackagesContractFixture() {
  const params = Object.fromEntries(useSearchParams().entries());
  const [entries, setEntries] = useState<PackageListEntry[] | null>([original]);
  return (
    <CatalogContext>
      <Button onClick={() => setEntries([{ ...original }])}>Alten Stand lesen</Button>
      <Button onClick={() => setEntries([{ ...original, name: 'Neue Wartung', version: 2 }])}>
        Gespeicherten Stand lesen
      </Button>
      <Button onClick={() => setEntries([])}>Archivierten Stand lesen</Button>
      <Button onClick={() => setEntries([exchange, original])}>Zwei Pakete lesen</Button>
      <Button onClick={() => setEntries(null)}>Fehler lesen</Button>
      {params.laedt ? (
        <PackagePageSkeleton />
      ) : (
        <PackagesContent
          page={!params.fehler && entries ? { entries, total: entries.length, hasAnyPackage: true } : null}
          query={parseLeistungListQuery(params)}
        />
      )}
    </CatalogContext>
  );
}
