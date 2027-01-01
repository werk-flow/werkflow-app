import { startTransition, useEffect, useState } from 'react';
import { AutomationsContent } from '@/components/automationen/automations-content';
import type { PhotoCaseListEntry, PhotoCasePage } from '@/lib/photo-cases/list-page';
import type { PhotoCaseStage } from '@/lib/photo-cases/stages';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

const entry = (id: string, customerName: string, reminderDue: boolean): PhotoCaseListEntry => ({
  id: `12760000-0000-4000-8000-00000000000${id}`,
  customerName,
  customerPhone: '0170 5550101',
  stageDate: '2026-12-20T08:00:00.000Z',
  awaitsCustomer: true,
  reminderDue,
  linkExpired: false,
  unsentPhotos: 0,
  deletable: true,
});

const customers: PhotoCasePage = {
  counts: { gesendet: 2, geoeffnet: 1, fotos: 0, geprueft: 1, bereit: 3 },
  entries: [entry('1', 'Familie Oberländer', false), entry('2', 'Renate Söllner', true)],
};

const ready = ['Gisela Pfannkuch', 'Thomas Wiegand', 'Café am Mühlbach'].map((name, index) => ({
  ...entry(String(index + 3), name, false),
  awaitsCustomer: false,
  deletable: false,
}));

// Only a case whose photos wait to be sent counts them.
const checked = [{ ...entry('6', 'Heinz Brandt', false), unsentPhotos: 2 }];

declare global {
  interface Window {
    /** Answers the held press on a step: with the step's customers, those named, or a failed read. */
    answerAutomationsStep: (stage: PhotoCaseStage, answer?: { only: string } | 'fails') => void;
  }
}

/** The page after its server read. An event lets the next read fail or a link expire; a refresh reads again. */
export function AutomationsContractFixture() {
  const [stage, setStage] = useState<PhotoCaseStage>('gesendet');
  const [data, setData] = useState<PhotoCasePage | null>(customers);
  useEffect(() => {
    window.answerAutomationsStep = (next, answer) => {
      const entries = { gesendet: customers.entries, geprueft: checked, bereit: ready }[String(next)] ?? [];
      const read =
        typeof answer === 'object'
          ? entries.filter(({ customerName }) => customerName === answer.only)
          : entries;
      window.listNavigationContract.commit(`/ui-contracts?schritt=${next}`);
      // As the router does it: the address and the page's new read arrive in one commit.
      startTransition(() => {
        setStage(next);
        setData(answer === 'fails' ? null : { ...customers, entries: read });
      });
    };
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
        query={{ stage, page: 1 }}
        data={data}
      />
    </main>
  );
}
