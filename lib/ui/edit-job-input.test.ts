import { expect, test } from 'bun:test';
import { buildEditJobInput, type EditJobDraft } from '@/components/auftraege/forms/edit-job-input';
import { job } from '../../tests/ui-contracts/example-job';

const CLIENT = '94000000-0000-4000-8000-000000000001';
const PROJECT = '94000000-0000-4000-8000-000000000002';
const draft: EditJobDraft = {
  jobNumber: job.jobNumber ?? '',
  sourceNumber: '',
  title: job.title,
  description: job.description ?? '',
  clientId: '',
  projectId: '',
  siteId: '',
  contactId: '',
  priority: job.priority,
  plannedDate: undefined,
  plannedTime: '',
  estimatedHours: '',
  plannedWorkingHours: '',
  location: job.location ?? '',
  selectedEmployees: [],
  assignmentTeamSourceId: null,
  visitPlan: null,
};

test('a new customer or project names the customer, the Einsatzort and the Ansprechpartner the job opened with', () => {
  const opened = { job: { ...job, plannedDate: null, plannedTime: null }, userIds: [] };
  const relations = { clientId: null, siteId: null, contactId: null };
  expect(buildEditJobInput(opened, { ...draft, clientId: CLIENT }, undefined)).toEqual({
    clientId: CLIENT,
    expected: relations,
    assignmentApproval: null,
  });
  expect(buildEditJobInput(opened, { ...draft, projectId: PROJECT }, undefined)).toEqual({
    projectId: PROJECT,
    expected: { ...relations, projectId: null },
    assignmentApproval: null,
  });
  expect(buildEditJobInput(opened, draft, undefined).expected).toEqual({});
});
