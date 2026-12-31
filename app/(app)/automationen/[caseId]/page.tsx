import { notFound, redirect } from 'next/navigation';

import { CaseContent } from '@/components/automationen/case-content';
import { logError } from '@/lib/logging';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';
import { readOfficeCase } from '@/lib/photo-cases/case-page-server';

export default async function AutomationCasePage({ params }: { params: Promise<{ caseId: string }> }) {
  const [{ membership }, { caseId }] = await Promise.all([resolvePageMembership(), params]);
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');
  const read = await readOfficeCase(membership, caseId, 'page').catch((error: unknown) => {
    logError('automationen.case_read_failed', error);
    return undefined;
  });
  if (read === null) notFound();
  return <CaseContent organizationId={membership.orgId} caseId={caseId} data={read ?? null} />;
}
