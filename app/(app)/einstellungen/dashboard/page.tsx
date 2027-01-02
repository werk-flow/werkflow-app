import { SettingsWithoutOptions } from '@/components/settings/settings-without-options';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';

export default async function DashboardSettingsPage() {
  await readSettingsSectionMembership('dashboard');
  return <SettingsWithoutOptions slug="dashboard" />;
}
