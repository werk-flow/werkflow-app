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
