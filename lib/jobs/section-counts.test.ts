import { expect, test } from 'bun:test';
import { job } from '../../tests/ui-contracts/example-job';
import { countedEntries, currentSectionCounts } from './list-page';
import type { Job, ProjectWithDetails } from './types';
import { buildUnifiedList } from './unified-list';

const server = { alle: 60, not_started: 40, in_progress: 12, interrupted: 8, undated: 9 };
const open: Job = { ...job, id: 'open' };
const running: Job = { ...job, id: 'running', executionState: 'in_progress', plannedDate: '2026-12-28' };
const page = buildUnifiedList([open, running], []);
const dated: ProjectWithDetails = {
  ...job,
  id: 'dated-project',
  name: 'Bad Familie Sommer',
  projectNumber: null,
  statusOverride: null,
  executionStateOverride: null,
  executionOverrideReason: null,
  plannedStartDate: '2026-12-28',
  plannedEndDate: null,
  client: null,
  jobCount: 2,
  completedJobCount: 0,
  inProgressJobCount: 0,
  parkedJobCount: 0,
};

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
  const project = { ...dated, plannedStartDate: null };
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

const never = () => false;

test('an own create counts only on the read it was made on', () => {
  const shown = buildUnifiedList([open, running, { ...job, id: 'created' }], []);
  const counts = (createdOnRead: (id: string) => boolean) =>
    currentSectionCounts(countedEntries(shown, page, createdOnRead), page, server);
  expect(counts((id) => id === 'created')).toEqual({ ...server, alle: 61, not_started: 41, undated: 10 });
  expect(counts(never)).toEqual(server);
});

test('a job counts through its project, whether it is created, served or moved there', () => {
  const linked: Job = { ...job, id: 'linked', projectId: 'elsewhere' };
  expect(countedEntries(buildUnifiedList([open, linked], []), page, () => true)).toEqual(
    buildUnifiedList([open], []),
  );
  const served = buildUnifiedList([linked], []);
  expect(countedEntries(served, served, never)).toEqual([]);
  const moved = buildUnifiedList([{ ...open, projectId: 'elsewhere' }, running], []);
  expect(currentSectionCounts(countedEntries(moved, page, never), page, server)).toEqual({
    ...server,
    alle: 59,
    not_started: 39,
    undated: 8,
  });
});

test('a deleted project keeps its count and its freed jobs add none until the next read', () => {
  const child: Job = { ...job, id: 'child', projectId: dated.id };
  const served = buildUnifiedList([open, child], [dated]);
  const deleted = buildUnifiedList([open, { ...child, projectId: null }], []);
  expect(currentSectionCounts(countedEntries(deleted, served, never), served, server)).toEqual(server);
});
