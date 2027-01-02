import { OwnQualificationRows, OwnTeamNames } from '@/components/mitarbeiter/own-qualification-rows';
import { OwnQualificationSections } from '@/components/mitarbeiter/own-qualification-sections';
import type { OwnQualificationProfile } from '@/lib/qualifications/types';

const qualification = (
  id: string,
  name: string,
  evidenceState: 'received' | 'not_required',
): OwnQualificationProfile['capabilities'][number] => ({
  definition: {
    id,
    organizationId: 'org-a',
    kind: 'certification',
    name,
    description: null,
    defaultExpiryWarningDays: 30,
    retiredAt: null,
  },
  record: {
    id: `record-${id}`,
    employeeRecordId: 'employee',
    capabilityId: id,
    capabilityKind: 'certification',
    validFrom: '2025-02-01',
    validUntil: '2028-01-31',
    issuer: null,
    renewalDueDate: null,
    confirmationStatus: 'unconfirmed',
    evidenceState,
    operationalNote: null,
    supersedesId: null,
    supersededAt: null,
  },
});

/** What the profile page puts below its form, without the server read: the widest badges a certificate shows. */
export const OWN_QUALIFICATIONS = (
  <OwnQualificationSections
    teams={<OwnTeamNames names={['Team Nord', 'Kundendienst']} />}
    qualifications={
      <OwnQualificationRows
        today="2026-12-14"
        capabilities={[
          qualification('gas', 'Gasinstallation nach TRGI', 'not_required'),
          qualification('cooling', 'Kältemittel Kategorie I', 'not_required'),
          qualification('water', 'Trinkwasserhygiene Kategorie A', 'received'),
        ]}
      />
    }
  />
);
