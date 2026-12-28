'use client';

import { StaleWorkList, WorkEditRetry } from '../shared/stale-work-list';
import { useContext, useState } from 'react';
import { Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { PageTabs } from '@/components/ui/page-tabs';
import { useJobCreation, type CreateJobSubmission } from './create-job-form-content';
import { useProjectCreation } from './create-project-form-content';
import type { CreateProjectSubmission } from './create-project-submission';
import type { OrgMemberOption } from '../shared/employee-multi-select';
import type { Job, Project } from '@/lib/jobs/types';
import type { ClientSelectItem } from '../shared/client-select-with-create';

interface CreateAuftragProjectDialogProps {
  members: OrgMemberOption[];
  jobs: Job[];
  defaultClient?: ClientSelectItem | undefined;
  defaultEmployeeIds?: string[] | undefined;
  readOnlyClient?: boolean | undefined;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onJobCreated?: (payload: { job: Job; assignedUserIds: string[] }) => void | Promise<void>;
  onProjectCreated?: (payload: { project: Project; linkedJobIds: string[] }) => void | Promise<void>;
  /**
   * Deferred submit (feedback canon, create from a dialog): when set, the
   * dialog closes as soon as the form validates and the list owns the server
   * call, the pending row, and the result. `onJobCreated` /
   * `onProjectCreated` are not called on that path.
   */
  onJobSubmit?: (submission: CreateJobSubmission) => void;
  onProjectSubmit?: (submission: CreateProjectSubmission) => void;
}

const CREATION_TABS = [
  { value: 'job', label: 'Auftrag' },
  { value: 'project', label: 'Projekt' },
];

export function CreateAuftragProjectDialog(props: CreateAuftragProjectDialogProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const controlled = props.open !== undefined;
  const open = props.open ?? internalOpen;
  const setOpen = controlled ? (value: boolean) => props.onOpenChange?.(value) : setInternalOpen;
  return (
    <>
      {!controlled && (
        <Button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          <Plus />
          <span className="sr-only sm:not-sr-only">Erstellen</span>
        </Button>
      )}
      {open && <CreationDialog options={props} setOpen={setOpen} />}
    </>
  );
}

/** Each opening starts a new pair of drafts. Only the visible one owns the form and submit. */
function CreationDialog({
  options,
  setOpen,
}: {
  options: CreateAuftragProjectDialogProps;
  setOpen: (open: boolean) => void;
}) {
  const {
    defaultClient,
    defaultEmployeeIds,
    readOnlyClient,
    onJobSubmit,
    onJobCreated,
    onProjectSubmit,
    onProjectCreated,
  } = options;
  const [activeTab, setActiveTab] = useState('job');
  const jobActive = activeTab === 'job';
  const job = useJobCreation({
    members: options.members,
    defaultClient,
    defaultEmployeeIds,
    readOnlyClient,
    isActive: jobActive,
    onSubmitDeferred: onJobSubmit
      ? (submission) => {
          setOpen(false);
          onJobSubmit(submission);
        }
      : undefined,
    onSuccess: async (payload) => {
      setOpen(false);
      await onJobCreated?.(payload);
    },
  });
  const project = useProjectCreation({
    jobs: options.jobs,
    defaultClient,
    readOnlyClient,
    isActive: !jobActive,
    onSubmitDeferred: onProjectSubmit
      ? (submission) => {
          setOpen(false);
          onProjectSubmit(submission);
        }
      : undefined,
    onSuccess: async (payload) => {
      setOpen(false);
      await onProjectCreated?.(payload);
    },
  });
  const draft = jobActive ? job.state : project;
  const form = useContext(StaleWorkList)
    ? { ...draft, submit: { ...draft.submit, disabled: true }, feedback: <WorkEditRetry /> }
    : draft;
  const tabs = (
    <PageTabs
      label="Auftrag oder Projekt"
      items={CREATION_TABS}
      value={activeTab}
      onChange={(tab) => {
        if (!form.submit.pending && !job.teamPending) setActiveTab(tab);
      }}
    />
  );
  return (
    <>
      <DialogLayout
        open
        onOpenChange={setOpen}
        size="form"
        workspace
        title={form.submit.label}
        description="Pflichtfelder sind markiert, wenn etwas fehlt."
        state={{ kind: 'form', tabs, form }}
      />
      {job.warnings}
    </>
  );
}
