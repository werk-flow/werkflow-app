import { SettingsWithoutOptions } from '@/components/settings/settings-without-options';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';

export default async function CalendarSettingsPage() {
  await readSettingsSectionMembership('kalender');
  return <SettingsWithoutOptions slug="kalender" />;
}
