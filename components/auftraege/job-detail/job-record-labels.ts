import { CalendarDays, Navigation, Phone, ReceiptText, SquarePen } from 'lucide-react';

export const JOB_BACK = { label: 'Aufträge', href: '/auftraege' };
export const JOB_EDIT = { label: 'Bearbeiten', icon: SquarePen };
export const JOB_CALL = { label: 'Anrufen', icon: Phone };
export const JOB_ROUTE = { label: 'Route', icon: Navigation };
export const JOB_INVOICE = { label: 'Rechnung erstellen', icon: ReceiptText };
export const JOB_BOARD = { label: 'Zur Plantafel', icon: CalendarDays };
export const JOB_DOCUMENTS = {
  title: 'Dokumente & Bilder',
  description: 'Lade Dateien zu diesem Auftrag hoch oder verknüpfe vorhandene Dokumente.',
  emphasizeUpload: false,
};
export const PROJECT_DOCUMENTS = { title: 'Dokumente', emphasizeUpload: false };
export const NO_CLIENT = 'Kein Kunde zugewiesen';
export const NO_PROJECT = 'Keinem Projekt zugeordnet';
