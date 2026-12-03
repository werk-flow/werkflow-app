import { expect, test } from 'bun:test';

// Isolate the action-world module mocks from the rest of the unit suite.
test('the report uses the completed item’s saved next date, never the current plan’s date', async () => {
  const child = Bun.spawn(
    [
      process.execPath,
      '--eval',
      `
    import assert from 'node:assert/strict';
    import { installActionWorld, signInAs, ORGANIZATION_A } from './lib/testing/fixtures/action-boundary-world';
    const world = installActionWorld({
      maintenance_due_work: [{
        id: 'due', organization_id: ORGANIZATION_A, status: 'completed',
        completed_on: '2026-12-31', scope_outcome: 'complete', job_id: 'job',
        maintenance_plan_revision_id: 'revision', next_due_date: '2027-01-31',
      }],
      jobs: [{ id: 'job', organization_id: ORGANIZATION_A, job_number: 'A-42' }],
      maintenance_plans: [{ id: 'plan', organization_id: ORGANIZATION_A, next_due_date: '2028-07-01' }],
      maintenance_plan_revision_equipment: [{
        id: 'link', organization_id: ORGANIZATION_A, maintenance_plan_revision_id: 'revision', equipment_id: 'equipment',
      }],
      installed_equipment: [{
        id: 'equipment', organization_id: ORGANIZATION_A, name: 'Wärmepumpe', equipment_number: 'AN-7',
        manufacturer: null, model: null, location_detail: null,
      }],
      maintenance_due_evidence_links: [], maintenance_visit_findings: [], maintenance_service_reports: [],
    });
    signInAs(world, 'buero');
    const { requireServiceManager } = await import('./lib/service-cases/manager-context');
    const { readVisitReportFacts } = await import('./lib/service-reports/reads');
    const { buildServiceReport } = await import('./lib/service-reports/build');
    const context = await requireServiceManager();
    assert.ok(!('success' in context));
    const result = await readVisitReportFacts(context, 'due');
    assert.ok(result.success);
    const report = buildServiceReport({ ...result.facts, issuedOn: '2027-01-01', recipient: { name: 'Max Mustermann', address: null }, site: null });
    assert.deepEqual(report.nextMaintenance, ['empfohlen im Januar 2027']);
  `,
    ],
    { cwd: process.cwd(), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
