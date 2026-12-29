import { notFound, redirect } from 'next/navigation';

import { CaseContent } from '@/components/automationen/case-content';
import { logError } from '@/lib/logging';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';
import { readPhotoCaseDetail } from '@/lib/photo-cases/case-page-server';
import { isAutomationReleasedFor } from '@/lib/photo-cases/release-gate';
import { uuidSchema } from '@/lib/validation/uuid';

export default async function AutomationCasePage({ params }: { params: Promise<{ caseId: string }> }) {
  const [{ membership }, { caseId }] = await Promise.all([resolvePageMembership(), params]);
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');
  if (!uuidSchema.safeParse(caseId).success) notFound();

  const organizationId = membership.orgId;
  const read = await isAutomationReleasedFor(organizationId)
    .then(async (released) => ({ data: released ? await readPhotoCaseDetail(organizationId, caseId) : null }))
    .catch((error: unknown) => {
      logError('automationen.case_read_failed', error);
      return null;
    });
  // Without the release, and for another organization's case, this address does not exist here.
  if (read && !read.data) notFound();
  return <CaseContent organizationId={organizationId} caseId={caseId} data={read?.data ?? null} />;
}
