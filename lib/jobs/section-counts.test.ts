import { expect, test } from 'bun:test';
import { job } from '../../tests/ui-contracts/edit-job-boundaries';
import { currentSectionCounts } from './list-page';
import type { Job, ProjectWithDetails } from './types';
import { buildUnifiedList } from './unified-list';

const server = { alle: 60, not_started: 40, in_progress: 12, interrupted: 8, undated: 9 };
const open: Job = { ...job, id: 'open' };
const running: Job = { ...job, id: 'running', executionState: 'in_progress', plannedDate: '2026-12-28' };
const page = buildUnifiedList([open, running], []);

test('a page the user has not changed shows the counts of the whole section, not of the page', () => {
  expect(currentSectionCounts(page, page, server)).toEqual(server);
});

test('own creates, edits and removals move the counts, and the page that brings them counts them once', () => {
  const created = buildUnifiedList([open, running, { ...job, id: 'created' }], []);
  const counted = { ...server, alle: 61, not_started: 41, undated: 10 };
  expect(currentSectionCounts(created, page, server)).toEqual(counted);
  expect(currentSectionCounts(created, created, counted)).toEqual(counted);

  const started = buildUnifiedList(
    [{ ...open, executionState: 'in_progress', plannedDate: '2026-12-29' }],
    [],
  );
  expect(currentSectionCounts(started, page, server)).toEqual({
    alle: 59,
    not_started: 39,
    in_progress: 12,
    interrupted: 8,
    undated: 8,
  });
});

test('a project without a start counts as undated although its jobs have dates, as on the server', () => {
  const project: ProjectWithDetails = {
    ...job,
    id: 'project',
    name: 'Heizzentrale',
    projectNumber: null,
    statusOverride: null,
    executionStateOverride: null,
    executionOverrideReason: null,
    plannedStartDate: null,
    plannedEndDate: null,
    client: null,
    jobCount: 1,
    completedJobCount: 0,
    inProgressJobCount: 0,
    parkedJobCount: 0,
  };
  const shown = buildUnifiedList([{ ...running, projectId: project.id }], [project]);
  expect(currentSectionCounts(shown, [], server)).toMatchObject({ alle: 61, undated: 10 });
});

test('a caller without the undated count never gets one, with or without a server page', () => {
  const assigned = { ...server, undated: undefined };
  expect(currentSectionCounts(page, [], assigned).undated).toBeUndefined();
  expect(currentSectionCounts(page, [], undefined)).toEqual({
    alle: 2,
    not_started: 1,
    in_progress: 1,
    interrupted: 0,
  });
});
