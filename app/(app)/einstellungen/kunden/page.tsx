import { SettingsWithoutOptions } from '@/components/settings/settings-without-options';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';

export default async function ClientsSettingsPage() {
  await readSettingsSectionMembership('kunden');
  return <SettingsWithoutOptions slug="kunden" />;
}
