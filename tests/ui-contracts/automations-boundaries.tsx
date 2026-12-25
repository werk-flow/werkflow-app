import { AutomationsContent } from '@/components/automationen/automations-content';
import type { PhotoCaseListEntry } from '@/lib/photo-cases/list-page';

const entry = (id: string, customerName: string, reminderDue: boolean): PhotoCaseListEntry => ({
  id: `12760000-0000-4000-8000-00000000000${id}`,
  customerName,
  customerPhone: '0170 5550101',
  createdAt: '2026-12-20T08:00:00.000Z',
  awaitsCustomer: true,
  reminderDue,
  deletable: true,
});

export function AutomationsContractFixture() {
  return (
    <main>
      <h1>Komponentenverträge</h1>
      <AutomationsContent
        organizationId="12760000-0000-4000-8000-000000000010"
        query={{ stage: 'gesendet', page: 1 }}
        data={{
          counts: { gesendet: 2, geoeffnet: 1, fotos: 0, geprueft: 0, bereit: 3 },
          entries: [entry('1', 'Familie Oberländer', false), entry('2', 'Renate Söllner', true)],
        }}
      />
    </main>
  );
}
