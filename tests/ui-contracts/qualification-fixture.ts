import './qualification-service-boundaries';
import type { OwnQualificationProfile } from '@/lib/qualifications/types';

export const readQualifications = () => structuredClone(window.uiContractQualifications);

/** The boundary's one certificate under names longer than a phone is wide, one without a place to break. */
export function longOwnQualifications(): OwnQualificationProfile {
  const { employees, capabilities, employeeCapabilities } = readQualifications();
  const [employee] = employees;
  const [definition] = capabilities;
  const [record] = employeeCapabilities;
  if (!employee || !definition || !record) throw new Error('The qualification boundary is empty.');
  return {
    employee,
    teamNames: ['Kundendienst, Wartung und Notdienst für Großanlagen im Landkreis und in der Region'],
    capabilities: [
      'Sachkunde für die Prüfung von Rückflussverhinderern und Systemtrennern in Trinkwasseranlagen',
      'Trinkwassererwärmungsanlagenwartungsbefähigungsnachweis',
    ].map((name) => ({
      definition: { ...definition, name },
      record: { ...record, id: name, validUntil: '2040-12-31' },
    })),
  };
}
