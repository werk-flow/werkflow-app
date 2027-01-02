import type { DocumentContextTarget } from '@/lib/documents/types';

/**
 * Tells the office who else can open what it links or uploads here. Only a job or project link opens a
 * document through an assignment (`lib/documents/access.ts`), so no other record has a hint.
 */
export function technicianAccessHint(
  target: DocumentContextTarget['kind'],
  files: 'Dokumente' | 'Dateien',
): string | null {
  const exception = 'Ausgenommen sind Rechnungen, Angebote und Verträge.';
  if (target === 'job') return `Zugewiesene Monteure können die ${files} öffnen. ${exception}`;
  if (target === 'project')
    return `Monteure mit einem Auftrag im Projekt können die ${files} öffnen. ${exception}`;
  return null;
}
