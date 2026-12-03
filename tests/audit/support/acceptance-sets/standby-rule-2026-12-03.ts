import { getBusinessTodayIso } from '../../../../lib/date-time/berlin';
import { createAdminClient } from '../../../golden/support/db/shared';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import { stateCaptureId } from '../acceptance-state-plan';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

/**
 * werk-flow/werkflow-planning#683 of 2026-12-03: „Bereitschaft ohne Einsatz“
 * in the Zeiterfassung settings. The Admin sees the rule with its form, Büro
 * reads it; first without a switch (a new organization counts no standby
 * without a call-out), then after the Admin's switch from today. The images
 * before the change are the page's visual references on `main`.
 */

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;
const settings = { route: '/einstellungen/zeiterfassung', view: { kind: 'page' }, ...both } as const;
/** The card lies below the break rule: each image scrolls its title to the middle. */
const reveal = 'Bereitschaft ohne Einsatz';

/** The Admin's switch from today: standby without a call-out counts as working time. */
async function switched(world: TestWorld): Promise<SurfaceDestination> {
  await surfaceFixture(world, 'time.standby-rule-switch', async () => {
    const admin = createAdminClient();
    const { count } = await admin
      .from('standby_working_time_rules')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', world.orgId)
      .throwOnError();
    await admin
      .rpc('save_standby_working_time_rule', {
        p_actor_id: world.users.admin.id,
        p_organization_id: world.orgId,
        p_counts_as_working_time: true,
        p_effective_from: getBusinessTodayIso(),
        p_expected_rule_count: count ?? 0,
      })
      .throwOnError();
    return world.orgId;
  });
  return { route: '/einstellungen/zeiterfassung' };
}

const captures: SetCapture[] = [
  { id: 'admin-ohne-umstellung', role: 'admin', ...settings, reveal },
  { id: 'buero-ohne-umstellung', role: 'buero', ...settings, reveal },
  { id: 'admin-umgestellt', role: 'admin', ...settings, destination: switched, reveal },
  { id: 'buero-umgestellt', role: 'buero', ...settings, destination: switched, reveal },
  // The section skeleton; the phone's held navigation shows none through the state harness.
  {
    id: stateCaptureId('admin-einstellungen', 'loading'),
    role: 'admin',
    ...settings,
    widths: [1280],
    state: 'loading',
  },
  // No error capture: the card's failure (RegionLoadError) renders on the server, and the harness fails only browser reads.
];

acceptanceSet({ id: 'standby-rule-2026-12-03', captures, standalone: [] });
