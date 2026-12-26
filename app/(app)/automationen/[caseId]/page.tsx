import { notFound, redirect } from 'next/navigation';

import { CaseContent } from '@/components/automationen/case-content';
import { logError } from '@/lib/logging';
import { resolvePageMembership } from '@/lib/org/page-context';
import { readOfficeCase } from '@/lib/photo-cases/case-page-server';

export default async function AutomationCasePage({ params }: { params: Promise<{ caseId: string }> }) {
  const [{ membership }, { caseId }] = await Promise.all([resolvePageMembership(), params]);
  if (!membership) redirect('/dashboard');
  const read = await readOfficeCase(membership, caseId, 'page').catch((error: unknown) => {
    logError('automationen.case_read_failed', error);
    return undefined;
  });
  if (read === 'forbidden') redirect('/dashboard');
  if (read === null) notFound();
  return <CaseContent organizationId={membership.orgId} caseId={caseId} data={read ?? null} />;
}
