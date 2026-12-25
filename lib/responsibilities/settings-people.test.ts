// The names in the responsibility settings, read apart from the state that
// decides about authority: the settings fail without them, a permission check
// does not. The file spawns itself: module mocks stay in the child.
import assert from 'node:assert/strict';
import { expect, test } from 'bun:test';
import { ORGANIZATION_A, installActionWorld, signInAs } from '@/lib/testing/fixtures/action-boundary-world';

const FIXTURE_FLAG = 'RESPONSIBILITY_SETTINGS_PEOPLE_FIXTURE';

async function runFixture(): Promise<void> {
  const record = (userId: string, lastName: string, exitDate: string | null = null) => ({
    id: `record-${userId}`,
    organization_id: ORGANIZATION_A,
    user_id: userId,
    first_name: 'Akte',
    last_name: lastName,
    exit_date: exitDate,
    personnel_access_lifecycles: [],
    personnel_onboarding_requirements: [],
  });
  const world = installActionWorld({
    organizations: [{ id: ORGANIZATION_A, admin_id: 'admin' }],
    organization_members: [
      ['admin', 'admin'],
      ['buero', 'buero'],
      ['fitter', 'employee'],
      ['former', 'employee'],
      ['recordless', 'employee'],
    ].map(([userId, role]) => ({ id: userId, organization_id: ORGANIZATION_A, user_id: userId, role })),
    employee_records: [
      record('admin', 'Zander'),
      record('buero', 'Mai'),
      record('fitter', 'Beck'),
      record('former', 'Ehemals', '2020-01-31'),
    ],
    profiles: [
      { id: 'admin', first_name: 'Ada', last_name: 'Öztürk', email: 'ada@example.test' },
      { id: 'buero', first_name: null, last_name: null, email: 'buero@example.test' },
      { id: 'recordless', first_name: 'Ohne', last_name: 'Akte', email: 'ohne@example.test' },
    ],
    organization_responsibility_configurations: [],
    organization_responsibility_assignments: [],
    organization_responsibility_delegations: [],
  });
  const { authorizeResponsibilityForTarget, getResponsibilitySettingsData } = await import('./server');
  const settingsPeople = async () => {
    const settings = await getResponsibilitySettingsData();
    assert.ok(settings.success);
    return settings.data.people;
  };
  const person = (
    userId: string,
    firstName: string,
    lastName: string,
    email: string | null,
    role: string,
  ) => ({
    employeeRecordId: `record-${userId}`,
    userId,
    firstName,
    lastName,
    email,
    role,
  });
  const fitter = person('fitter', 'Akte', 'Beck', null, 'employee');

  // Every active member with a record, by German name order: the profile's name, or the record's without one.
  signInAs(world, 'admin');
  world.callerId = 'admin';
  assert.deepEqual(await settingsPeople(), [
    fitter,
    person('buero', 'Akte', 'Mai', 'buero@example.test', 'buero'),
    person('admin', 'Ada', 'Öztürk', 'ada@example.test', 'admin'),
  ]);

  // A field worker sees only their own name.
  signInAs(world, 'employee');
  world.callerId = 'fitter';
  assert.deepEqual(await settingsPeople(), [fitter]);

  // Without the names the settings fail; a permission check never reads them.
  signInAs(world, 'admin');
  world.callerId = 'admin';
  world.failingTables.add('profiles');
  assert.deepEqual(await getResponsibilitySettingsData(), { success: false, error: 'load_failed' });
  const authorization = await authorizeResponsibilityForTarget({
    organizationId: ORGANIZATION_A,
    responsibility: 'time_approval',
    actorUserId: 'admin',
    targetUserId: 'fitter',
    targetRole: 'employee',
  });
  assert.equal(authorization.success, true);
}

if (process.env[FIXTURE_FLAG] === '1') {
  await runFixture();
} else {
  test('the responsibility settings name the active members, and only they wait for the names', async () => {
    const child = Bun.spawn([process.execPath, import.meta.path], {
      env: { ...process.env, [FIXTURE_FLAG]: '1' },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect(code, `${stdout}\n${stderr}`).toBe(0);
  });
}
