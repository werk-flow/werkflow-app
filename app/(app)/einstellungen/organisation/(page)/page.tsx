import { redirect } from 'next/navigation';

import { OrganizationSettings } from '@/components/settings/organization-settings-form';
import { ORGANIZATION_MEMORY_PATH } from '@/lib/ai/memory/note';
import { isAiReleasedFor } from '@/lib/ai/release-gate';
import { readAiOrganizationSwitch } from '@/lib/ai/settings';
import { readOrganizationDeletionScope } from '@/lib/org/deletion-scope';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';
import { getCachedMemberCount } from '@/lib/data/cached';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { formatBerlin } from '@/lib/utils';
import { canAdminister } from '@/lib/org/can-administer';

export default async function OrganizationSettingsPage() {
  const { membership: activeMembership } = await readSettingsSectionMembership('organisation');

  const supabase = await createSupabaseServerClient();
  const isAdmin = canAdminister(activeMembership.role);
  // Only an Admin may delete or switch WerkFlow KI, so only an Admin reads either.
  const [{ data: organization, error }, deletionScope, aiSwitch] = await Promise.all([
    supabase
      .from('organizations')
      .select('id, name, unique_code, created_at')
      .eq('id', activeMembership.orgId)
      .single(),
    isAdmin ? readOrganizationDeletionScope(activeMembership.orgId) : null,
    isAdmin ? readAiOrganizationSwitch(activeMembership.orgId) : null,
  ]);
  // The reader logged a failure and cached nothing; the details show it.
  const memberCount = await getCachedMemberCount(activeMembership.orgId).catch(() => null);

  const readFailed = error && error.code !== 'PGRST116';
  if (!organization && !readFailed) redirect('/dashboard');

  return (
    <OrganizationSettings
      key={activeMembership.orgId}
      organizationId={activeMembership.orgId}
      role={activeMembership.role}
      organization={
        organization && {
          name: organization.name,
          uniqueCode: organization.unique_code,
          createdAtLabel: formatBerlin(organization.created_at, 'longDate'),
          memberCount,
        }
      }
      deletionScope={deletionScope && (deletionScope.success ? deletionScope.scope : deletionScope.error)}
      aiSwitch={aiSwitch}
      aiMemoryHref={isAiReleasedFor(activeMembership.orgId) ? ORGANIZATION_MEMORY_PATH : null}
    />
  );
}
