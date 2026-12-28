import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

async function runFixture(name: string): Promise<void> {
  const child = Bun.spawn([process.execPath, resolve(import.meta.dir, `../testing/fixtures/${name}.ts`)], {
    cwd: resolve(import.meta.dir, '../..'),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
}

test('the project time card includes time beyond the first page of jobs or fails the whole read', async () => {
  await runFixture('project-job-pages');
});

test('the project time card reads the approved corrections once per request, not once per job', async () => {
  await runFixture('project-job-time-reads');
});

test("the project time card reads each person's days once per request, not once per job", async () => {
  await runFixture('project-job-day-reads');
});

test('a project read whose merged days exceed the row bound returns what each job read returns', async () => {
  await runFixture('project-job-day-read-bound');
});

test('a job read keeps the jobless break and clock-out after its clock-in, as corrected', async () => {
  await runFixture('job-read-paired-clock-out');
});

test("the job and project time lists count no correction fact of a person's removed employee record", async () => {
  await runFixture('job-read-removed-record');
});

test('a job counts the work of an added day beside its break as the week does, and nothing of another job', async () => {
  await runFixture('job-time-after-added-day');
});

test('a job counts the work a break end starts for it, once, as the week does', async () => {
  await runFixture('job-time-after-break-end');
});
