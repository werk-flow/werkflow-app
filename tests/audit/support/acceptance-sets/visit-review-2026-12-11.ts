import { randomUUID } from 'node:crypto';
import { expect, type Locator } from '@playwright/test';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { createAdminClient } from '../../../golden/support/db/shared';
import { seedJob, seedJobAssignment } from '../../../golden/support/db/work';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet } from '../acceptance-sets';

/**
 * werk-flow/werkflow-planning#722 of 2026-12-11: the „Besuch prüfen“ entry in
 * Aufgaben for Admin and Büro after the field worker reported a visit as
 * teilweise erledigt or nicht möglich from the phone. The reports go through
 * the database function the field sync kind calls. The employee's Aufgaben
 * never shows the entry, and an organization without reports shows none.
 */

// One job per world, reported once as teilweise and once, on a second job, as nicht möglich.
const seeded = new Map<string, Promise<void>>();

async function reportVisit(world: TestWorld, suffix: string, payload: Record<string, string | null>) {
  const jobId = await seedJob({
    orgId: world.orgId,
    actorId: world.users.admin.id,
    jobNumber: `AUF-BESUCH-${suffix}-${world.runId.slice(0, 8)}`,
    title: suffix === '1' ? 'Heizungswartung Gasbrennwerttherme' : 'Austausch Badarmatur',
  });
  await seedJobAssignment({
    orgId: world.orgId,
    actorId: world.users.admin.id,
    jobId,
    userId: world.users.employee.id,
  });
  const { error } = await createAdminClient().rpc(
    'record_job_visit_outcome',
    rpcArgs('record_job_visit_outcome', {
      p_organization_id: world.orgId,
      p_actor_id: world.users.employee.id,
      p_operation_id: randomUUID(),
      p_job_id: jobId,
      p_outcome: payload.outcome ?? 'partial',
      p_open_point: payload.openPoint ?? null,
      p_not_possible_reason: payload.reason ?? null,
      p_note: payload.note ?? null,
      p_captured_at: new Date().toISOString(),
    }),
  );
  if (error) throw new Error(`Visit report seed failed: ${error.message}`);
}

const withReports = async (world: TestWorld) => {
  const seeding =
    seeded.get(world.runId) ??
    (async () => {
      await reportVisit(world, '1', {
        outcome: 'partial',
        openPoint: 'Abgasmessung fehlt, Messgerät defekt',
      });
      await reportVisit(world, '2', { outcome: 'not_possible', reason: 'no_access', note: null });
    })();
  seeded.set(world.runId, seeding);
  await seeding;
  return { route: '/aufgaben' };
};

const expectEntries = async (scope: Locator) => {
  const section = scope.page().getByTestId('attention-visit-review-tasks');
  await expect(section.getByText('Besuch prüfen')).toBeVisible();
  await expect(section.getByText(/Teilweise erledigt: Abgasmessung fehlt/)).toBeVisible();
  await expect(section.getByText(/Nicht möglich: Kein Zutritt/)).toBeVisible();
};

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;

acceptanceSet({
  id: 'visit-review-2026-12-11',
  captures: [
    // Before the reports: the organization's Aufgaben without the entry.
    {
      id: 'admin-ohne-meldung',
      role: 'admin',
      route: '/aufgaben',
      view: { kind: 'page' },
      session: 'outsider',
      ...both,
    },
    {
      id: 'admin-besuch-pruefen',
      role: 'admin',
      route: '/aufgaben',
      view: { kind: 'page' },
      destination: withReports,
      act: expectEntries,
      ...both,
    },
    {
      id: 'buero-besuch-pruefen',
      role: 'buero',
      route: '/aufgaben',
      view: { kind: 'page' },
      destination: withReports,
      act: expectEntries,
      ...both,
    },
    {
      id: 'employee-ohne-besuch-pruefen',
      role: 'employee',
      route: '/aufgaben',
      view: { kind: 'page' },
      destination: withReports,
      act: async (scope: Locator) => {
        await expect(scope.page().getByTestId('attention-visit-review-tasks')).toHaveCount(0);
      },
      widths: [375],
      schemes: ['light'],
    },
    {
      id: 'admin-loading',
      role: 'admin',
      route: '/aufgaben',
      view: { kind: 'page' },
      state: 'loading',
      ...both,
    },
    { id: 'admin-error', role: 'admin', route: '/aufgaben', view: { kind: 'page' }, state: 'error', ...both },
  ],
  standalone: [],
});
