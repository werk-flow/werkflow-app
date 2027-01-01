import type { MaintenanceContractDetail } from '@/lib/maintenance/contract-page';
import { formatGermanDate } from '@/lib/utils';

export const contractBack = { label: 'Wartung', href: '/service/wartung' };
export const contractTitle = (number: string) => `Wartungsvertrag ${number}`;
export const EVERY_SITE = 'Alle Einsatzorte';
export const plansTitle = 'Wartungspläne';

/** The files as one group of the record. Its loading view draws the same words. */
export const contractFiles = {
  title: 'Dokumente & Bilder',
  description: 'Bestätigte Vertrags- und Fristunterlagen dieses Wartungsvertrags.',
  bare: true,
  emphasizeUpload: false,
} as const;

export const noPlans = {
  title: 'Noch keine Wartungspläne zugeordnet',
  reason: 'Ohne Plan entstehen aus diesem Vertrag keine Fälligkeiten.',
  nextStep: 'Ordne in der Wartung einen Plan mit „Vertrag zuordnen“ diesem Vertrag zu.',
};
export const noPlansOnPage = {
  title: 'Keine Wartungspläne auf dieser Seite',
  reason: 'Die Pläne dieses Vertrags stehen auf den vorigen Seiten.',
  nextStep: 'Blättere zurück.',
};

type ContractDates = Pick<
  MaintenanceContractDetail['coverage'],
  'coverageNumber' | 'reference' | 'validFrom' | 'validUntil' | 'noticeDate' | 'renewalDate' | 'reviewDueDate'
>;

/** The numbers and dates of a contract, in the order the office checks them. */
export function contractFacts(coverage: ContractDates) {
  const date = (value: string | null) => formatGermanDate(value, { empty: 'Nicht festgelegt' });
  return [
    { label: 'Vertragsnummer', value: coverage.coverageNumber },
    { label: 'Vertragsnummer im Altsystem', value: coverage.reference || 'Nicht erfasst' },
    { label: 'Gültig ab', value: date(coverage.validFrom) },
    { label: 'Gültig bis', value: date(coverage.validUntil) },
    { label: 'Kündigungsfrist prüfen am', value: date(coverage.noticeDate) },
    { label: 'Verlängerung', value: date(coverage.renewalDate) },
    { label: 'Interne Wiedervorlage', value: date(coverage.reviewDueDate) },
  ];
}
