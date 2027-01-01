import { useState, type ReactNode } from 'react';

import { LeistungenPageSkeleton } from '@/components/angebote/leistungen/leistungen-skeleton';
import { LeistungenContent } from '@/components/angebote/leistungen/leistungen-content';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { BannerProvider } from '@/components/ui/banner';
import { parseLeistungListQuery } from '@/lib/price-catalog/list-page';
import type { LeistungListEntry } from '@/lib/price-catalog/types';
import { useSearchParams } from './list-navigation-service-boundaries';

// The Leistungen list as its page mounts it (docs/features/commercial-and-finance.md): the URL selects
// the rows, `?fehler=1` fails the page's read, and the writes answer through
// leistungen-service-boundaries.ts.

const ORGANIZATION_ID = '20000000-0000-4000-8000-00000000000a';
const SERVICE = {
  kind: 'arbeit',
  taxRateBasisPoints: 1900,
  archived: false,
  nextValidFrom: null,
} as const;
const VERSION = { recordedAt: '2026-01-01T08:00:00.000Z', superseded: false };
const ENTRIES: LeistungListEntry[] = [
  {
    ...SERVICE,
    id: 'monteur',
    leistungNumber: 'L-100',
    name: 'Arbeitszeit Monteur',
    description: 'Geselle, je angefangene Viertelstunde',
    unit: 'hour',
    currentVersionId: 'monteur-v2',
    nextValidFrom: '2027-01-01',
    versions: [
      { ...VERSION, id: 'monteur-v3', validFrom: '2027-01-01', salePriceCents: 6900, costRateCents: 4000 },
      { ...VERSION, id: 'monteur-v2', validFrom: '2026-01-01', salePriceCents: 6500, costRateCents: 3800 },
      { ...VERSION, id: 'monteur-v1', validFrom: '2025-01-01', salePriceCents: 6200, costRateCents: 0 },
    ],
  },
  {
    ...SERVICE,
    id: 'anfahrt',
    leistungNumber: 'L-200',
    name: 'Anfahrt Zone 1',
    description: '',
    // A stored code outside the unit list.
    unit: null,
    currentVersionId: 'anfahrt-v1',
    versions: [
      { ...VERSION, id: 'anfahrt-v1', validFrom: '2026-01-01', salePriceCents: 4900, costRateCents: null },
    ],
  },
  {
    ...SERVICE,
    id: 'notdienst',
    leistungNumber: 'L-300',
    name: 'Notdienstpauschale',
    description: '',
    unit: 'flat_rate',
    archived: true,
    currentVersionId: 'notdienst-v1',
    versions: [
      { ...VERSION, id: 'notdienst-v1', validFrom: '2026-01-01', salePriceCents: 9900, costRateCents: null },
    ],
  },
];

function LeistungenList(): React.JSX.Element {
  const params = Object.fromEntries(useSearchParams().entries());
  const query = parseLeistungListQuery(params);
  // A read of the page brings new row objects for the same services.
  const [read, setRead] = useState({ key: '', entries: ENTRIES });
  const key = JSON.stringify(params);
  if (read.key !== key)
    setRead({
      key,
      entries: ENTRIES.filter(
        (entry) =>
          !params.leer &&
          entry.archived === (query.view === 'archiviert') &&
          entry.name.toLocaleLowerCase('de').includes(query.search.toLocaleLowerCase('de')),
      ).map((entry) =>
        params.revised && entry.id === 'monteur'
          ? { ...entry, description: 'B', taxRateBasisPoints: 700 }
          : { ...entry },
      ),
    });
  if (params.laedt) return <LeistungenPageSkeleton />;
  return (
    <LeistungenContent
      page={
        params.fehler
          ? null
          : {
              entries: read.entries,
              total: read.entries.length,
              hasAnyLeistung: !params.leer,
              priceDate: '2026-11-13',
            }
      }
      query={query}
    />
  );
}

export function CatalogContext({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <BannerProvider>
      <OrganizationProvider
        initialMemberships={[
          {
            orgId: ORGANIZATION_ID,
            name: 'Musterbetrieb Haustechnik GmbH',
            uniqueCode: ORGANIZATION_ID,
            role: 'buero',
            joinedAt: '2026-09-01T00:00:00Z',
          },
        ]}
        initialActiveOrgId={ORGANIZATION_ID}
        initialActiveOrgCookieNeedsSync={false}
      >
        <main className="h-dvh">{children}</main>
      </OrganizationProvider>
    </BannerProvider>
  );
}

export function LeistungenContractFixture() {
  return (
    <CatalogContext>
      <LeistungenList />
    </CatalogContext>
  );
}
