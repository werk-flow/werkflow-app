import {
  getJobHref,
  getLatestUpdatedAt,
  getProjectHref,
  type buildWorkContextGroups,
  type JobDocumentGroup,
  type ProjectDocumentGroup,
  type SimpleDocumentGroup,
} from '@/lib/documents/work-context-groups';
import type { OrganizationDocument } from '@/lib/documents/types';
import { getJobDisplayTitle, getProjectDisplayTitle, type ProjectWithDetails } from '@/lib/jobs/types';

/** A project, job, customer or employee as the grouped view draws it, with the files linked to it. */
export type WorkContextRecord = {
  /** Stable while the view is open: it remembers which records are open. */
  rowId: string;
  kind: 'Projekt' | 'Auftrag' | 'Kunde' | 'Mitarbeiter';
  title: string;
  number: string | null;
  /** Says more than the kind and stands in its place, such as „Einzelauftrag“. */
  note: string | null;
  /** Null for a record without a number: it has no page of its own yet. */
  href: string | null;
  documents: OrganizationDocument[];
  /** A project's jobs with files. They follow the project's own files. */
  jobs: WorkContextRecord[];
  fileCount: number;
  latestUpdatedAt: string | null;
};

function linkedJobRecord({ job, documents }: JobDocumentGroup, project: ProjectWithDetails | null) {
  return {
    rowId: `job:${job.id}`,
    kind: 'Auftrag',
    title: getJobDisplayTitle(job),
    number: job.jobNumber,
    note: project ? null : 'Einzelauftrag',
    href: getJobHref({ job, project }),
    documents,
    jobs: [],
    fileCount: documents.length,
    latestUpdatedAt: getLatestUpdatedAt(documents),
  } satisfies WorkContextRecord;
}

function projectRecord({
  project,
  directDocuments,
  childJobGroups,
  totalDocumentCount,
}: ProjectDocumentGroup): WorkContextRecord {
  const jobCount = childJobGroups.length;
  return {
    rowId: `project:${project.id}`,
    kind: 'Projekt',
    title: getProjectDisplayTitle(project),
    number: project.projectNumber,
    note: `${jobCount} ${jobCount === 1 ? 'Auftrag' : 'Aufträge'} mit Dateien`,
    href: getProjectHref(project),
    documents: directDocuments,
    jobs: childJobGroups.map((group) => linkedJobRecord(group, project)),
    fileCount: totalDocumentCount,
    latestUpdatedAt: getLatestUpdatedAt([
      ...directDocuments,
      ...childJobGroups.flatMap((group) => group.documents),
    ]),
  };
}

function personRecord({ id, title, typeLabel, href, documents }: SimpleDocumentGroup): WorkContextRecord {
  return {
    rowId: `${typeLabel}:${id}`,
    kind: typeLabel,
    title,
    number: null,
    note: null,
    href,
    documents,
    jobs: [],
    fileCount: documents.length,
    latestUpdatedAt: getLatestUpdatedAt(documents),
  };
}

/** The groups in the order the view shows them: projects, other jobs, customers, employees. */
export function toWorkContextRecords(groups: ReturnType<typeof buildWorkContextGroups>): WorkContextRecord[] {
  return [
    ...groups.projectGroups.map(projectRecord),
    ...groups.standaloneJobGroups.map((group) => linkedJobRecord(group, null)),
    ...[...groups.clientGroups, ...groups.employeeGroups].map(personRecord),
  ];
}
