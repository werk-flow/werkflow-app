import type { ReactNode } from 'react';
import { CalendarClock, MapPin, Pencil, Phone } from 'lucide-react';

export const casePath = {
  back: { label: 'Service', href: '/service' },
  crumbs: [{ label: 'Servicefälle', href: '/service/faelle' }],
};

export const editCase = { id: 'bearbeiten', label: 'Bearbeiten', icon: Pencil };
export const callContact = { id: 'anrufen', label: 'Anrufen', icon: Phone };
export const routeToSite = { id: 'route', label: 'Route', icon: MapPin };
export const planFollowUp = { id: 'nachfassen', icon: CalendarClock, label: 'Nachfassaktion anlegen' };
export const caseDocumentNote =
  'Dokumente werden aus der zentralen Ablage verknüpft. Es entsteht keine Dateikopie.';

/** The shared file list and its placeholder keep their toolbar. Without the
 * outer card's padding both buttons fit the narrow facts column. */
export function CaseFiles({ children }: { children: ReactNode }) {
  return (
    <div className="[&>[data-slot=contextual-documents-frame]]:border-0 [&>[data-slot=contextual-documents-frame]]:p-0">
      {children}
    </div>
  );
}
