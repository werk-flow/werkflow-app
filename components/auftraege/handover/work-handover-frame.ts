import { CheckCircle2, Eye } from 'lucide-react';

/** What the page and its loading view both show. No directive: the server renders the loading view. */
export const HANDOVER_BACK = { label: 'Aufträge', href: '/auftraege' };
export const HANDOVER_FALLBACK = 'Übergabeprüfung';
export const HANDOVER_WORK_LABELS = { job: 'Auftrag öffnen', project: 'Projekt öffnen' } as const;
/**
 * What a release reads as once it was taken back. A package leaves `released` only through the withdrawal,
 * so only the current release of a released package still holds. The package answers this for every
 * release, the events only for the newest 50.
 */
export const RELEASE_WITHDRAWN = 'Zurückgenommen';
export const RELEASE_STEP = {
  title: 'Übergabe an das Büro',
  detail: 'Kundenfähige Inhalte auswählen, prüfen und als unveränderliche Freigabe sichern.',
  release: { label: 'Freigeben und übergeben', icon: CheckCircle2 },
  preview: { label: 'Vorschau öffnen', icon: Eye },
} as const;
