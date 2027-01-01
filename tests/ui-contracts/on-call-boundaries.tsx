// The Bereitschaft dialogs over isolated actions: every save waits in the write gate, and the refusal
// `lost_answer` stands for an answer that never arrives.
import { useEffect, useState } from 'react';
import ServiceListsLayout from '@/app/(app)/service/(lists)/layout';
import { OnCallWeekSkeleton } from '@/components/loading-states/on-call-skeletons';
import { BannerProvider } from '@/components/ui/banner';
import { ContractPathname } from './service-boundaries';
import { OnCallWeekContent } from '@/components/on-call/on-call-week-content';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';
import { OnCallHandoverDialog } from '@/components/on-call/on-call-handover-dialog';
import { OnCallHistoryDialog } from '@/components/on-call/on-call-history-dialog';
import { OnCallShiftDialog } from '@/components/on-call/on-call-shift-dialog';
import { Button } from '@/components/ui/button';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import type { OnCallPerson, OnCallShift } from '@/lib/on-call/types';

const PEOPLE: OnCallPerson[] = [
  { employeeRecordId: 'contract-mehmet', name: 'Mehmet Kaya', phone: '0561 1234', active: true },
  { employeeRecordId: 'contract-jonas', name: 'Jonas Weber', phone: null, active: true },
  { employeeRecordId: 'contract-left', name: 'Petra Lang', phone: null, active: false },
];

function runningShift(member: string, name: string, label: string, hoursLeft: number): OnCallShift {
  const startsAt = new Date(Date.now() - 3_600_000).toISOString();
  const endsAt = new Date(Date.now() + hoursLeft * 3_600_000).toISOString();
  const state = { startsAt, endsAt, label, cancelledAt: null, handoverNote: 'Schlüssel im Fahrzeug.' };
  const change = { ...state, actorName: 'Sabine Kirsch', memberIds: [member] };
  return {
    ...state,
    id: `contract-shift-${member}`,
    version: 2,
    members: [{ employeeRecordId: member, name, phone: null }],
    history: [
      {
        ...change,
        kind: 'planned',
        version: 1,
        createdAt: startsAt,
        memberIds: ['contract-deleted'],
      },
      { ...change, kind: 'changed', version: 2, createdAt: startsAt },
    ],
  };
}

const DIALOGS = ['Planen', 'Ändern', 'Übergeben', 'Verlauf'] as const;

export function OnCallDialogsHost(): React.JSX.Element {
  const [running] = useState(() => [
    runningShift('contract-mehmet', 'Mehmet Kaya', 'Heizung', 24),
    runningShift('contract-left', 'Petra Lang', 'Sanitär', 48),
  ]);
  const [open, setOpen] = useState<(typeof DIALOGS)[number] | null>(null);
  const settle = useSettleOnChange(running);
  const shared = {
    organizationId: 'contract-organization',
    people: PEOPLE,
    settle,
    onClose: () => setOpen(null),
  };
  const shift = running[1];
  return (
    <>
      {DIALOGS.map((name) => (
        <Button key={name} type="button" variant="outline" onClick={() => setOpen(name)}>
          {name}
        </Button>
      ))}
      {open === 'Planen' && <OnCallShiftDialog {...shared} shift={null} />}
      {open === 'Ändern' && shift && <OnCallShiftDialog {...shared} shift={shift} />}
      {open === 'Übergeben' && <OnCallHandoverDialog {...shared} running={running} />}
      {open === 'Verlauf' && shift && <OnCallHistoryDialog {...shared} shift={shift} />}
    </>
  );
}

declare global {
  interface Window {
    onCallWeekFails?: boolean;
    onCallWeekEmpty?: boolean;
    onCallWeekExtended?: boolean;
    /** Who has the running shift, in place of Mehmet Kaya. */
    onCallWeekContact?: { name: string; phone: string };
    /** Nobody is on call now. */
    onCallWeekQuiet?: boolean;
    onCallWeekLoads?: boolean;
    /** The Monday of the week the address asks for. */
    onCallWeekMonday?: string;
  }
}

const requestedMonday = () => window.onCallWeekMonday ?? '2026-11-09';

function readWeek() {
  if (window.onCallWeekFails) return null;
  const heating = runningShift('contract-mehmet', 'Mehmet Kaya', 'Heizung', 24);
  heating.members = heating.members.map((member) => ({
    ...member,
    phone: '0561 1234',
    ...window.onCallWeekContact,
  }));
  if (window.onCallWeekExtended) {
    heating.version += 1;
    heating.endsAt = new Date(Date.parse(heating.endsAt) + 5 * 3_600_000).toISOString();
  }
  const plumbing = runningShift('contract-jonas', 'Jonas Weber', 'Sanitär', 48);
  const closed = { ...plumbing, id: 'closed', label: 'Klima', cancelledAt: plumbing.startsAt };
  return {
    monday: requestedMonday(),
    shifts: window.onCallWeekEmpty ? [] : window.onCallWeekQuiet ? [closed] : [heating, closed],
    running: window.onCallWeekQuiet ? [] : [heating, plumbing],
    people: PEOPLE,
  };
}

/** The page in the Service layout. A route refresh reads its week again, or shows its loading view. */
export function OnCallWeekHost(): React.JSX.Element {
  const read = () => ({
    loads: Boolean(window.onCallWeekLoads),
    monday: requestedMonday(),
    week: readWeek(),
  });
  const [{ loads, monday, week }, setRoute] = useState(read);
  useEffect(() => {
    const refresh = () => setRoute(read());
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, []);
  return (
    <ContractPathname.Provider value="/service/bereitschaft">
      <BannerProvider>
        <main className="h-dvh">
          <ServiceListsLayout>
            {loads ? (
              <OnCallWeekSkeleton />
            ) : (
              <OnCallWeekContent
                key={monday}
                organizationId="contract-organization"
                monday={monday}
                week={week}
              />
            )}
          </ServiceListsLayout>
        </main>
      </BannerProvider>
    </ContractPathname.Provider>
  );
}
