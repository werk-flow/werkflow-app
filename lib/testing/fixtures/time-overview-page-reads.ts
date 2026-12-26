// The real Zeiterfassung page over the in-memory database: when the read of the
// organization's time settings fails, only the own time is unknown. The page
// still renders its content with the clock actions, and hands it no overview.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { EMPTY_HOLIDAY_CALENDAR } from '@/lib/personnel/targets';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import { CALLER_ID, ORGANIZATION_A, signInAs } from './action-boundary-world';
import { field, installPageWorld, renderTree } from './page-render';

const recordId = '6e000000-0000-4000-8000-000000000001';
const world = await installPageWorld({
  organizations: [{ id: ORGANIZATION_A, admin_id: '6e000000-0000-4000-8000-000000000002' }],
  organization_members: [],
  employee_records: [
    {
      id: recordId,
      organization_id: ORGANIZATION_A,
      user_id: CALLER_ID,
      first_name: 'Erika',
      last_name: 'Beispiel',
      entry_date: null,
      exit_date: null,
      employee_earlier_employments: [],
      personnel_access_lifecycles: [],
      personnel_onboarding_requirements: [],
    },
  ],
  time_entries: [],
});
let settingsReadFails = false;
const cached = { ...(await import('@/lib/data/cached')) };
mock.module('@/lib/data/cached', () => ({
  ...cached,
  getCachedOrganizationCalendar: async () => EMPTY_HOLIDAY_CALENDAR,
  getCachedOrganizationSettings: async (organizationId: string) => {
    // As the cached reader does (lib/data/cached-read-failure.ts).
    if (settingsReadFails) throw new Error('organization_settings_read_failed');
    return getDefaultTimeTrackingSettings(organizationId);
  },
}));
const { default: ZeiterfassungPage } = await import('@/app/(app)/zeiterfassung/(page)/page');

/** The overview the page hands its content. */
async function initialOverview(): Promise<unknown> {
  const tree = await renderTree(() => ZeiterfassungPage({ searchParams: Promise.resolve({}) }));
  const content = tree.find((element) => field(element, 'props', 'initialOverview') !== undefined);
  assert.ok(content, 'the Zeiterfassung page rendered no content');
  return field(content, 'props', 'initialOverview');
}

signInAs(world, 'employee');
assert.ok(await initialOverview(), 'readable settings gave no overview');
settingsReadFails = true;
assert.equal(await initialOverview(), null, 'a failed settings read gave an overview');
