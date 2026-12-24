import type { ClosedMonths } from '@/lib/time-accounts/closed-months-missing-absences';
import { formatBerlin } from '@/lib/utils';

const monthList = new Intl.ListFormat('de', { type: 'conjunction' });

/**
 * What a person reads about closed months once their absence change is saved,
 * or null when there is nothing to say: every closed month still fits, or the
 * caller may not learn it (`undefined`). One text fits a new, a changed and a
 * cancelled absence. `own` is the person's own absence, which they cannot
 * settle themselves.
 */
export function closedMonthsNote(
  closedMonths: ClosedMonths | undefined,
  reader: 'own' | 'office',
): string | null {
  if (closedMonths === null) {
    return 'Hinweis: Alles ist gespeichert. Nur ob ein abgeschlossener Monat betroffen ist, konnte nicht geprüft werden. Falls ja, bleibt er unverändert, bis ein Admin ihn wieder öffnet.';
  }
  if (!closedMonths || closedMonths.length === 0) return null;
  const months = monthList.format(closedMonths.map((month) => formatBerlin(month, 'monthYear')));
  const one = closedMonths.length === 1;
  const closed = one ? `Der ${months} ist bereits abgeschlossen.` : `${months} sind bereits abgeschlossen.`;
  const consequence =
    reader === 'own'
      ? `Damit das in deinem Zeitkonto zählt, muss ein Admin in deinem Betrieb ${one ? 'den Monat' : 'die Monate'} wieder öffnen. Du musst nichts noch einmal eintragen.`
      : `Zeitkonto und Lohnexport bleiben für ${one ? 'diesen Monat' : 'diese Monate'} unverändert, bis ein Admin ${one ? 'ihn' : 'sie'} wieder öffnet.`;
  return `Hinweis: ${closed} ${consequence}`;
}
