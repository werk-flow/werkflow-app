import { useEffect, useState } from 'react';
import { EmploymentConditionsSection } from '@/components/mitarbeiter/employment-conditions-section';
import { WorkScheduleSection } from '@/components/mitarbeiter/work-schedule-section';
import { PersonnelRecordDetailContent } from '@/components/mitarbeiter/personnel-record-detail-content';
import { PersonalienSection } from '@/components/mitarbeiter/personalien-section';
import { BannerProvider } from '@/components/ui/banner';
import type { WorkSchedule } from '@/lib/personnel/schedule';
import type { EmployeeRecord, EmploymentCondition } from '@/lib/personnel/types';

// The record's Beschäftigung and Arbeitszeitmodell with one version each. The spec lands the page's
// next read, as a refresh would, with what the database then holds.

declare global {
  interface Window {
    uiContractPersonnelTerms:
      | ((change: {
          record?: Partial<EmployeeRecord>;
          schedule?: Partial<WorkSchedule>;
          condition?: Partial<EmploymentCondition>;
        }) => void)
      | null;
  }
}

const row = {
  organizationId: 'contract-organization',
  employeeRecordId: 'contract-record',
  validFrom: '2026-01-01',
  note: null,
  createdBy: null,
  createdAt: '2026-01-01T08:00:00Z',
  updatedAt: '2026-01-01T08:00:00Z',
};

export function PersonnelTermsContractFixture(): React.JSX.Element {
  const [{ record, schedules, conditions }, setRead] = useState<{
    record: EmployeeRecord;
    schedules: WorkSchedule[];
    conditions: EmploymentCondition[];
  }>({
    record: {
      ...row,
      id: row.employeeRecordId,
      userId: 'contract-member',
      inviteId: null,
      employeeNumber: 'MA-001',
      firstName: null,
      lastName: null,
      phone: null,
      privateEmail: null,
      street: null,
      postalCode: null,
      city: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      entryDate: row.validFrom,
      exitDate: null,
      notes: null,
    },
    schedules: [{ ...row, id: 'contract-schedule', dayMinutes: [480, 480, 480, 480, 480, 0, 0] }],
    conditions: [
      {
        ...row,
        id: 'contract-condition',
        employmentType: 'vollzeit',
        weeklyHours: 40,
        vacationDaysPerYear: 30,
      },
    ],
  });
  useEffect(() => {
    window.uiContractPersonnelTerms = ({ record, schedule, condition }) =>
      setRead((read) => ({
        record: { ...read.record, ...record },
        schedules: read.schedules.map((version) => ({ ...version, ...schedule })),
        conditions: read.conditions.map((version) => ({ ...version, ...condition })),
      }));
  }, []);
  if (record.userId === null)
    return (
      <BannerProvider>
        <PersonnelRecordDetailContent
          detail={{
            record,
            schedules,
            conditions,
            events: [],
            hasPendingInvite: false,
            loginDeleted: false,
            profileName: null,
            profileEmail: null,
          }}
          actorNames={{}}
          canEdit
          canAdministerAccess
          qualificationSummary={null}
          lifecycle={null}
        />
      </BannerProvider>
    );
  return (
    <BannerProvider>
      <main className="space-y-6 p-4">
        <h1>Komponentenverträge</h1>
        <PersonalienSection record={record} canEdit />
        <EmploymentConditionsSection recordId="contract-record" conditions={conditions} canEdit />
        <WorkScheduleSection
          recordId="contract-record"
          schedules={schedules}
          conditions={conditions}
          canEdit
        />
      </main>
    </BannerProvider>
  );
}
