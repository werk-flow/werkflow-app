import { expect, test } from 'bun:test';
import { job } from '../../tests/ui-contracts/example-job';
import { pickedProjectJobs, syncProjectJobLinks } from './project-job-links';

const selected = pickedProjectJobs(
  ['a', 'b', 'c'],
  [
    { value: 'a', label: 'A', clientId: null },
    { value: 'b', label: 'B', clientId: 'customer', projectId: 'other' },
  ],
  [],
);

const linkCalls = [
  ['a', { projectId: 'project', expected: { projectId: null, clientId: null } }],
  ['b', { projectId: 'project', expected: { projectId: null, clientId: 'customer' } }],
  ['c', { projectId: 'project', expected: { projectId: null } }],
];

test('a picked job keeps its customer when the picker reads another one, until it is deselected', () => {
  const changed = ['a', 'b', 'c'].map((value) => ({ value, label: value, clientId: 'colleague' }));
  expect(pickedProjectJobs(['a', 'b', 'c'], changed, selected)).toEqual([
    { id: 'a', clientId: null },
    { id: 'b', clientId: 'customer' },
    { id: 'c', clientId: 'colleague' },
  ]);
  const withoutB = pickedProjectJobs(['a'], changed, selected);
  expect(pickedProjectJobs(['a', 'b'], changed, withoutB)).toEqual([
    { id: 'a', clientId: null },
    { id: 'b', clientId: 'colleague' },
  ]);
});

test('creating a project keeps only successful links and compares even an empty customer', async () => {
  const calls: unknown[] = [];
  const result = await syncProjectJobLinks({
    projectId: 'project',
    selected,
    updateJob: async (id, input) => {
      calls.push([id, input]);
      if (id === 'b') return { success: false, error: 'job_changed' };
      return { success: true, job: { ...job, id } };
    },
  });
  expect(calls).toEqual(linkCalls);
  expect(result.failedJobIds).toEqual(['b']);
  expect(result.linkedJobIds).toEqual(['a', 'c']);
});

test('editing skips retained jobs, drops failed links and keeps failed unlinks', async () => {
  const calls: unknown[] = [];
  const result = await syncProjectJobLinks({
    projectId: 'project',
    selected: [...selected, { id: 'kept' }],
    originalJobIds: ['kept', 'd', 'e'],
    updateJob: async (id, input) => {
      calls.push([id, input]);
      if (id === 'b' || id === 'd') throw new Error('offline');
      return { success: true, job: { ...job, id } };
    },
  });
  expect(calls).toEqual([
    ...linkCalls,
    ['d', { projectId: '', expected: { projectId: 'project' } }],
    ['e', { projectId: '', expected: { projectId: 'project' } }],
  ]);
  expect(result.failedJobIds).toEqual(['b', 'd']);
  expect(result.linkedJobIds).toEqual(['a', 'c', 'kept', 'd']);
});
