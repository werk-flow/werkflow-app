import { DocumentSettings } from '@/components/settings/document-settings';
import { readCompanyProfile } from '@/lib/company-profile/reads';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

// Admin and Büro open this section; an employee goes to their profile
// (lib/settings/sections.ts). The profile reader, every action and the PDF's
// route handler check the role again.
export default async function DokumenteSettingsPage() {
  const { membership } = await readSettingsSectionMembership('dokumente');
  const stored = await readCompanyProfile(createSupabaseAdminClient(), {
    orgId: membership.orgId,
    isManagerOrAbove: canDoOfficeWork(membership.role),
  });
  return (
    <DocumentSettings organizationId={membership.orgId} profile={stored.success ? stored.profile : null} />
  );
}
