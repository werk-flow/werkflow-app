import { useEffect, useState } from 'react';
import { AutomationsContent } from '@/components/automationen/automations-content';
import type { PhotoCaseListEntry, PhotoCasePage } from '@/lib/photo-cases/list-page';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';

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
/** The stage has one page; its second went with its last customer. */
const vanishedPage: PhotoCasePage = { ...customers, entries: [] };

/** The page after its server read. An event lets the next read fail or go to a page that is gone; a refresh reads again. */
export function AutomationsContractFixture() {
  const [read, setRead] = useState<{ page: number; data: PhotoCasePage | null }>({
    page: 1,
    data: customers,
  });
  useEffect(() => {
    const succeed = () => setRead({ page: 1, data: { ...customers } });
    const expire = () => {
      const entries = customers.entries.map((row) => ({ ...row, linkExpired: row.reminderDue }));
      setRead({ page: 1, data: { ...customers, entries } });
    };
    const fail = () => setRead({ page: 1, data: null });
    const vanish = () => setRead({ page: 2, data: vanishedPage });
    window.addEventListener(ROUTE_REFRESH_EVENT, succeed);
    window.addEventListener('contract-automations-link-expired', expire);
    window.addEventListener('contract-automations-read-fails', fail);
    window.addEventListener('contract-automations-page-gone', vanish);
    return () => {
      window.removeEventListener(ROUTE_REFRESH_EVENT, succeed);
      window.removeEventListener('contract-automations-link-expired', expire);
      window.removeEventListener('contract-automations-read-fails', fail);
      window.removeEventListener('contract-automations-page-gone', vanish);
    };
  }, []);
  return (
    <main>
      <h1>Komponentenverträge</h1>
      <AutomationsContent
        organizationId="12760000-0000-4000-8000-000000000010"
        query={{ stage: 'gesendet', page: read.page }}
        data={read.data}
      />
    </main>
  );
}
