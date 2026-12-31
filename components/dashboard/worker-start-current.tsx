import type { FieldSyncTodayAssignment } from '@werkflow/contracts/today';
import { Navigation, Phone } from 'lucide-react';

import { ListDayVisit } from '@/components/shared/list-day-visit';
import { StatusPill } from '@/components/ui/badge';
import { currentVisitDetails, workerStartRow } from './worker-start-rows';

export function WorkerStartCurrent({ assignment }: { assignment: FieldSyncTodayAssignment }) {
  const { title, requestedOutcome, customerName } = assignment;
  const { href, place } = workerStartRow(assignment);
  const { window: scheduled, route, call } = currentVisitDetails(assignment);
  return (
    <ListDayVisit
      status={
        <StatusPill domain="work" state="in_progress">
          Läuft
        </StatusPill>
      }
      time={scheduled ? `Jetzt · ${scheduled}` : 'Jetzt'}
      title={title}
      work={[requestedOutcome, customerName].filter(Boolean).join(' · ')}
      place={place}
      shortcuts={[
        { icon: Navigation, label: 'Route', href: route },
        { icon: Phone, label: 'Anrufen', href: call },
      ]}
      open={{ href, label: 'Einsatz öffnen', caption: `Jetzt: ${title}` }}
    />
  );
}
