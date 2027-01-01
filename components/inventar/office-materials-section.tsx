'use client';

import type { ReactElement } from 'react';

import { JobMaterialsSection, type JobMaterialsSectionProps } from './job-materials-section';
import { officeMaterialLine } from './office-material-line';
import { InheritedJobMaterialGroups, ProjectMaterialTotals } from './project-material-sections';

const officeParts: NonNullable<JobMaterialsSectionProps['office']> = {
  materialLine: officeMaterialLine,
  JobGroups: InheritedJobMaterialGroups,
  ProjectTotals: ProjectMaterialTotals,
};

/** The material of a job or a project for Admin and Büro. */
export function OfficeMaterialsSection(props: Omit<JobMaterialsSectionProps, 'office'>): ReactElement {
  return <JobMaterialsSection {...props} office={officeParts} />;
}
