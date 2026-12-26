// The Bereitschaft dialogs over isolated actions: every save waits in the write gate, and the refusal
// `lost_answer` stands for an answer that never arrives.
import { useEffect, useState } from 'react';
import { OnCallWeekContent } from '@/components/on-call/on-call-week-content';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';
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
  }
}

export function OnCallWeekHost() {
  const [week] = useState(() => {
    const heating = runningShift('contract-mehmet', 'Mehmet Kaya', 'Heizung', 24);
    const plumbing = runningShift('contract-jonas', 'Jonas Weber', 'Sanitär', 48);
    const closed = { ...plumbing, id: 'closed', label: 'Klima', cancelledAt: plumbing.startsAt };
    return {
      monday: '2026-11-09',
      shifts: window.onCallWeekEmpty ? [] : [heating, closed],
      running: [heating, plumbing],
      people: PEOPLE,
    };
  });
  const [failed, setFailed] = useState(window.onCallWeekFails);
  useEffect(() => {
    const refresh = () => setFailed(window.onCallWeekFails);
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, []);
  return <OnCallWeekContent organizationId="contract-organization" week={failed ? null : week} />;
}
