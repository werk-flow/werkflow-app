import { useEffect, useState } from 'react';
import { AutomationsContent } from '@/components/automationen/automations-content';
import type { PhotoCaseListEntry, PhotoCasePage } from '@/lib/photo-cases/list-page';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

const entry = (id: string, customerName: string, reminderDue: boolean): PhotoCaseListEntry => ({
  id: `12760000-0000-4000-8000-00000000000${id}`,
  customerName,
  customerPhone: '0170 5550101',
  stageDate: '2026-12-20T08:00:00.000Z',
  awaitsCustomer: true,
  reminderDue,
  linkExpired: false,
  unsentPhotos: reminderDue ? 0 : 2,
  deletable: true,
});

const customers: PhotoCasePage = {
  counts: { gesendet: 2, geoeffnet: 1, fotos: 0, geprueft: 0, bereit: 3 },
  entries: [entry('1', 'Familie Oberländer', false), entry('2', 'Renate Söllner', true)],
};

/** The page after its server read. An event lets the next read fail or a link expire; a refresh reads again. */
export function AutomationsContractFixture() {
  const [data, setData] = useState<PhotoCasePage | null>(customers);
  useEffect(() => {
    const succeed = () => setData({ ...customers });
    const expire = () => {
      const entries = customers.entries.map((row) => ({ ...row, linkExpired: row.reminderDue }));
      setData({ ...customers, entries });
    };
    const fail = () => setData(null);
    window.addEventListener(ROUTE_REFRESH_EVENT, succeed);
    window.addEventListener('contract-automations-link-expired', expire);
    window.addEventListener('contract-automations-read-fails', fail);
    return () => {
      window.removeEventListener(ROUTE_REFRESH_EVENT, succeed);
      window.removeEventListener('contract-automations-link-expired', expire);
      window.removeEventListener('contract-automations-read-fails', fail);
    };
  }, []);
  return (
    <main>
      <h1>Komponentenverträge</h1>
      <AutomationsContent
        organizationId="12760000-0000-4000-8000-000000000010"
        query={{ stage: 'gesendet', page: 1 }}
        data={data}
      />
    </main>
  );
}
