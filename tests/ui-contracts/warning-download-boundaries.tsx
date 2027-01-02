// The job page's saves that the server refuses with a warning, whose dialog downloads only then:
// the contract fails or holds that download and looks for the entered data afterwards.
import { useEffect, useState, type ComponentType, type ReactElement } from 'react';

import { CreateJobDialog } from '@/components/auftraege/forms/create-job-dialog';
import {
  JobDetailContentDialogs,
  useJobDetailDialogVisibility,
} from '@/components/auftraege/job-detail/job-detail-content-dialogs';
import { useJobDetailAssignments } from '@/components/auftraege/job-detail/use-job-detail-assignments';
import { useJobDetailMetadataFields } from '@/components/auftraege/job-detail/use-job-detail-metadata-fields';
import type { OrgMemberOption } from '@/components/auftraege/shared/employee-multi-select';
import * as shared from '@/components/shared/lazy-dialog';
import { MetadataSection } from '@/components/shared/metadata-section';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import type { CreateJobInput, updateJobAssignments as serverUpdateJobAssignments } from '@/lib/jobs/actions';
import type { CreateJobResult, UpdateJobAssignmentsResult, UpdateJobResult } from '@/lib/jobs/types';
import type { AssignmentEvaluation } from '@/lib/qualifications/types';
import { job } from './example-job';
import { holdWrite, unexpectedWrite } from './held-write-boundary';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

declare global {
  interface Window {
    uiContractWarnings?: {
      /** What the server refuses the save for until it carries a reason; `both` asks for the qualification first. */
      warning: 'planning' | 'qualification' | 'both';
      /** What a warning download does that starts now. */
      downloads: 'fail' | 'wait' | 'work';
      /** Ends the waiting download. */
      release?: () => void;
      /** The reason of each save, null for one without. */
      reasons: (string | null)[];
      /** What each job edit sent besides its reasons. */
      edits?: unknown[];
      /** A job number that someone else took meanwhile. */
      takenNumber?: string;
      /** The numbers of the created jobs. */
      createdNumbers: string[];
      /** The job belongs to a project, which a route refresh brings with a colleague's customer. */
      inProject?: boolean;
      /** The job is parked, so the server refuses each edit of its schedule. */
      parked?: boolean;
    };
  }
}

function contract(): NonNullable<Window['uiContractWarnings']> {
  if (!window.uiContractWarnings) throw new Error('The warning contract is not set up.');
  return window.uiContractWarnings;
}

/** `lazyDialog` as the two warnings load through it. */
export function lazyDialog<P extends { open: boolean; onOpenChange: (open: boolean) => void }>(
  load: () => Promise<ComponentType<P>>,
): shared.LazyDialog<P> {
  return shared.lazyDialog(async () => {
    const { downloads } = contract();
    if (downloads === 'fail') throw new Error('chunk download failed');
    if (downloads === 'wait')
      await new Promise<void>((resolve) => {
        contract().release = resolve;
      });
    return load();
  });
}

const MEMBER = '9a000000-0000-4000-8000-000000000201';
const PROJECT = '9a000000-0000-4000-8000-000000000205';
const PROJECT_SITE = '9a000000-0000-4000-8000-000000000206';
const COLLEAGUES_SITE = '9a000000-0000-4000-8000-000000000202';
const COLLEAGUES_CLIENT = '9a000000-0000-4000-8000-000000000203';
const COLLEAGUES_PROJECT = '9a000000-0000-4000-8000-000000000204';

const evaluation: AssignmentEvaluation = {
  jobId: job.id,
  assessedForDate: '2026-11-02',
  selectedUserIds: [MEMBER],
  selectedEmployeeRecordIds: [],
  requirementCoverage: [],
  apprenticeWarning: { status: 'apprentices_only', apprenticeNames: ['Jonas Weber'] },
  requiresOverride: true,
  fingerprint: 'qualification-1',
};

type Approvals = {
  assignmentApproval?: { reason: string } | null | undefined;
  planningApproval?: { reason: string } | null | undefined;
};

/** The refusal of a save without its reasons, or null once it carries them. */
function refusal({ assignmentApproval, planningApproval }: Approvals) {
  const { warning, reasons } = contract();
  reasons.push((planningApproval ?? assignmentApproval)?.reason ?? null);
  if (warning !== 'planning' && !assignmentApproval)
    return { success: false as const, error: 'qualification_warning' as const, evaluation };
  if (warning === 'qualification' || planningApproval) return null;
  return {
    success: false as const,
    error: 'planning_warning' as const,
    fingerprint: 'planning-1',
    conflicts: [
      {
        kind: 'overlap' as const,
        severity: 'warning' as const,
        employeeRecordId: null,
        employeeName: 'Jonas Weber',
        localDate: '2026-11-02',
        message: 'Ist schon eingeplant.',
        details: {},
      },
    ],
  };
}

export async function updateJob(
  _jobId: string,
  { assignmentApproval, planningApproval, ...changes }: Approvals & Partial<typeof job>,
): Promise<UpdateJobResult> {
  (contract().edits ??= []).push(changes);
  if (contract().parked) return { success: false, error: 'planning_job_parked' };
  return refusal({ assignmentApproval, planningApproval }) ?? { success: true, job: { ...job, ...changes } };
}

/** As on the server, the taken number comes out only after the warnings. */
export async function createJob({
  title,
  jobNumber = '',
  assignmentApproval,
  planningApproval,
}: CreateJobInput): Promise<CreateJobResult> {
  const refused = refusal({ assignmentApproval, planningApproval });
  if (refused) return refused;
  const { takenNumber, createdNumbers } = contract();
  if (jobNumber === takenNumber) return { success: false, error: 'job_number_taken' };
  createdNumbers.push(jobNumber);
  return { success: true, job: { ...job, jobNumber, title: title ?? job.title } };
}

export async function updateJobAssignments(
  ...[, , assignmentApproval, , planningApproval]: Parameters<typeof serverUpdateJobAssignments>
): Promise<UpdateJobAssignmentsResult> {
  return refusal({ assignmentApproval, planningApproval }) ?? { success: true };
}

/** The job page's other writes, which this contract never reaches. */
export const deleteJob = unexpectedWrite;
export async function updateProject(projectId: string, input: unknown) {
  if (!window.uiContractOfficeProject && !window.uiContractWarnings?.inProject) return unexpectedWrite();
  const refusal = await holdWrite('update-project', { projectId, input });
  return { success: false, error: refusal ?? 'update_failed' };
}

export const useOrganization = () => ({ activeOrgId: job.organizationId });

/** Who the assign dialog marks as not plannable: nobody. */
export const readInBackground = () => Promise.resolve({ success: true, notes: [] });

const members: OrgMemberOption[] = [
  { userId: MEMBER, firstName: 'Jonas', lastName: 'Weber', role: 'employee' },
];

function JobPage(): ReactElement {
  const [liveJob, setLiveJob] = useState(job);
  // A route refresh brings a colleague's title, customer, project, Einsatzort, duration and effort.
  useEffect(() => {
    const refresh = () =>
      setLiveJob({
        ...job,
        title: 'Heizkörper tauschen',
        clientId: COLLEAGUES_CLIENT,
        client: {
          id: COLLEAGUES_CLIENT,
          organizationId: job.organizationId,
          name: 'Hausverwaltung Lindenhof GmbH',
          clientType: 'gewerblich',
          customerNumber: null,
          invoiceEmail: null,
          invoiceDelivery: 'email',
          email: null,
          phone: null,
          address: null,
          notes: null,
          createdAt: job.createdAt,
          updatedAt: job.updatedAt,
        },
        projectId: COLLEAGUES_PROJECT,
        project: { id: COLLEAGUES_PROJECT, name: 'Heizungstausch', projectNumber: 'P-2026-0007' },
        siteId: COLLEAGUES_SITE,
        estimatedDurationMinutes: 60,
        plannedWorkingMinutes: 150,
      });
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, []);
  const dialogs = useJobDetailDialogVisibility();
  const assignment = useJobDetailAssignments({
    liveJob,
    setLiveJob,
    dialogMembers: members,
    setShowAssignDialog: dialogs.setShowAssignDialog,
  });
  const { metadataFields, inlineEditWarningDialog } = useJobDetailMetadataFields({
    job,
    liveJob,
    displayTitle: job.title,
    applyLiveJobPatch: (patch) => setLiveJob((current) => ({ ...current, ...patch })),
  });
  // The project has an Einsatzort that its job does not name, so a save that compares the job's values shows.
  const { clientId, siteId, contactId } = liveJob;
  const parentProject = contract().inProject
    ? {
        id: PROJECT,
        name: 'Badsanierung',
        projectNumber: 'P-2026-0003',
        clientId,
        siteId: siteId ?? PROJECT_SITE,
        contactId,
      }
    : undefined;
  return (
    <main>
      <h1>Komponentenverträge</h1>
      <Button onClick={assignment.openAssignDialog}>Zuweisen</Button>
      <Button onClick={() => dialogs.handleEditDialogOpenChange(true)}>Auftrag bearbeiten</Button>
      <Button onClick={() => dialogs.setShowClientDialog(true)}>Kunde zuordnen</Button>
      <Button onClick={() => dialogs.setShowProjectDialog(true)}>Projekt zuordnen</Button>
      <CreateJobDialog members={members} />
      <MetadataSection title="Details" fields={metadataFields} isEditable />
      <JobDetailContentDialogs
        dialogs={dialogs}
        liveJob={liveJob}
        parentProject={parentProject}
        projectInfo={null}
        displayTitle={job.title}
        members={members}
        membersFailure={null}
        assignment={assignment}
        applyLiveJobPatch={() => undefined}
        isDeletingRef={{ current: false }}
        suppressRefreshRef={{ current: false }}
        inlineEditWarningDialog={inlineEditWarningDialog}
      />
    </main>
  );
}

export function WarningDownloadContractFixture(): ReactElement {
  return (
    <BannerProvider>
      <JobPage />
    </BannerProvider>
  );
}
