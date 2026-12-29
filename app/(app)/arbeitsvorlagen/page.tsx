import type { ReactElement } from 'react';
import { redirect } from 'next/navigation';

import { WorkTemplatesContent } from '@/components/arbeitsvorlagen/work-templates-content';
import { getInventoryLocationOptions } from '@/lib/inventory/catalog-actions';
import { getQualificationWorkspace } from '@/lib/qualifications/workspace-actions';
import { getWorkTemplates } from '@/lib/work-templates/actions';
import { requireTemplateOrganization } from './template-organization';

export default async function WorkTemplatesPage(): Promise<ReactElement> {
  await requireTemplateOrganization();
  // These server actions each resolve the cookie-backed active organization.
  // Keep them sequential so Partial Prerendering cannot finish one cookie
  // scope while a sibling lookup is still suspended.
  const templatesResult = await getWorkTemplates();
  const inventoryResult = await getInventoryLocationOptions();
  const qualificationsResult = await getQualificationWorkspace();
  if (!templatesResult.success) {
    if (templatesResult.error === 'not_authorized') redirect('/dashboard');
    if (['not_authenticated', 'no_active_org', 'not_a_member'].includes(templatesResult.error))
      redirect('/login');
  }
  const read =
    templatesResult.success && inventoryResult.success && qualificationsResult.success
      ? {
          initialTemplates: templatesResult.data,
          inventoryLocations: inventoryResult.locations,
          capabilities: qualificationsResult.data.capabilities.filter((capability) => !capability.retiredAt),
        }
      : null;
  return <WorkTemplatesContent read={read} />;
}
