import type { ListSubpageCopy } from '@/components/shared/list-subpage';

// The title rows of the service lists. Each page and its skeleton read the same entry.
export const SERVICE_SUBPAGES = {
  cases: {
    title: 'Servicefälle',
    description: 'Störungen, Reparaturen und vermutete Gewährleistungsfälle vom Eingang bis zur Nacharbeit.',
    action: 'Servicefall erfassen',
  },
  equipment: {
    title: 'Anlagen & Geräte',
    description: 'Installierte Anlagen an Kundeneinsatzorten mit Kennungen, Dokumenten und Servicehistorie.',
    action: 'Anlage erfassen',
  },
  onCall: {
    title: 'Bereitschaft',
    description: 'Wer außerhalb der Arbeitszeit erreichbar ist. Alle im Team sehen es auf der Startseite.',
    action: 'Bereitschaft planen',
  },
} satisfies Record<string, ListSubpageCopy>;
