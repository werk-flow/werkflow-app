import type { TimeAccountSettingsData } from '@/lib/time-accounts/queries';
import { formatBerlin } from '@/lib/utils';

export const SETTINGS_DESCRIPTION =
  'Jede Änderung gilt ab einem Datum. Frühere Versionen bleiben nachvollziehbar.';
export const POLICY_DESCRIPTION =
  'Der Startsatz nutzt die sechs Aktivitätsarten und 0, 50 oder 100 Prozent. Weitere Sätze und Prozentwerte können später ergänzt werden. Jeder Tag gilt nach der Version mit dem spätesten Beginn bis zu diesem Tag.';
export const POLICY_NAME = 'Name';
export const POLICY_DATE = 'Gültig ab';
export const ASSIGNMENT_DESCRIPTION =
  'Standardmäßig gilt die Organisationsregel. Bei Bedarf kann für einzelne Mitarbeitende eine datumswirksame Ausnahme festgelegt werden.';

export function accountDescription(open: number, total: number) {
  return `${open} von ${total} Zeitkonten sind eröffnet. Ein Monat umfasst jede Person, die in ihm beschäftigt ist: Eintritt spätestens an seinem letzten Tag, Austritt frühestens an seinem ersten. Jeder Anfangssaldo wird mit Datum und Grund ausdrücklich bestätigt.`;
}

export function mappingDescription(current: TimeAccountSettingsData['payrollMapping']) {
  const status = current
    ? `Aktuell: Version ${current.version}, bestätigt am ${formatBerlin(current.confirmedAt, 'date')}. Eine Änderung speichert eine neue Version, frühere Lohnexporte behalten ihre.`
    : 'Noch nicht bestätigt. Prüfe die vorgeschlagenen Codes, passe sie an deine Lohnabrechnung an und bestätige sie. Ohne Zuordnung gibt es keinen Lohnexport.';
  return `${status} Jede Version übernimmt die Personalnummern aus den Personalien.`;
}
