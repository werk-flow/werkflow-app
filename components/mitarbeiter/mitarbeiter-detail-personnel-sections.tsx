'use client';

import { PersonalienSection } from './personalien-section';
import { EmploymentConditionsSection } from './employment-conditions-section';
import { WorkScheduleSection } from './work-schedule-section';
import { SicknessReportsSection } from './sickness-reports-section';
import { SchoolDaysSection } from './school-days-section';
import { PersonnelHistorySection } from './personnel-history-section';
import {
  PersonnelQualificationSummary,
  type PersonnelQualificationSummaryData,
} from './personnel-qualification-summary';
import { ResponsibilitySummarySection } from './responsibility-summary-section';
import { PersonnelLifecycleSection } from './personnel-lifecycle-section';
import { RegionLoadError } from '@/components/shared/region-load-error';
import type { PersonnelDetail } from '@/lib/personnel/actions';
import type { PersonnelLifecycleView } from '@/lib/personnel/lifecycle-actions';
import type { ResponsibilitySettingsData } from '@/lib/responsibilities/server';

type PersonnelSections = {
  personnel: PersonnelDetail | null;
  actorNames: Record<string, string> | null;
  canEdit: boolean;
  qualificationSummary: PersonnelQualificationSummaryData | null;
  lifecycle: PersonnelLifecycleView | null;
  canAdministerAccess: boolean;
  member?: { personnelLoadFailed: boolean; responsibilitySettings: ResponsibilitySettingsData | null };
};

function withoutFile(failed: boolean) {
  return {
    facts: failed
      ? [
          {
            id: 'file-error',
            region: <RegionLoadError title="Die Personalakte konnte nicht geladen werden" />,
          },
        ]
      : [],
    main: [],
    afterMain: [],
    history: [],
  };
}

/** Only member records have a profile and responsibilities. A missing file leaves their work intact. */
export function personnelSections({
  personnel,
  actorNames,
  canEdit,
  qualificationSummary,
  lifecycle,
  canAdministerAccess,
  member,
}: PersonnelSections) {
  if (!personnel) return withoutFile(member?.personnelLoadFailed ?? false);
  const { record, conditions, schedules, events } = personnel;
  const showOfficeSections = !member || canEdit;
  return {
    facts: [{ id: 'personal', region: <PersonalienSection record={record} canEdit={canEdit} /> }],
    main: [
      {
        id: 'conditions',
        region: (
          <EmploymentConditionsSection recordId={record.id} conditions={conditions} canEdit={canEdit} />
        ),
      },
      {
        id: 'schedule',
        region: (
          <WorkScheduleSection
            recordId={record.id}
            schedules={schedules}
            conditions={conditions}
            canEdit={canEdit}
          />
        ),
      },
      ...(showOfficeSections
        ? [
            { id: 'sickness', region: <SicknessReportsSection recordId={record.id} /> },
            { id: 'school', region: <SchoolDaysSection recordId={record.id} conditions={conditions} /> },
          ]
        : []),
      {
        id: 'lifecycle',
        region: lifecycle ? (
          <PersonnelLifecycleSection
            key={lifecycle.employeeRecordId}
            data={lifecycle}
            canManage={canEdit}
            canAdministerAccess={canAdministerAccess}
          />
        ) : (
          <RegionLoadError title="Der Personalprozess konnte nicht geladen werden" />
        ),
      },
    ],
    afterMain: [
      ...(showOfficeSections
        ? [{ id: 'qualifications', region: <PersonnelQualificationSummary data={qualificationSummary} /> }]
        : []),
      ...(member
        ? [
            {
              id: 'responsibilities',
              region: member.responsibilitySettings ? (
                <ResponsibilitySummarySection
                  employeeRecordId={record.id}
                  data={member.responsibilitySettings}
                />
              ) : (
                <RegionLoadError title="Verantwortlichkeiten konnten nicht geladen werden" />
              ),
            },
          ]
        : []),
    ],
    history: [{ id: 'history', region: <PersonnelHistorySection events={events} actorNames={actorNames} /> }],
  };
}
