import 'server-only';

import type { AdminClient } from '@/lib/supabase/admin';
import type { LabelWave } from './detail-reads';
import { offerDetailHref, requestWorkHref, WORK_TARGET_KIND_LABELS, type WorkTargetKind } from './types';

/** The Servicefall made of the Anfrage, and the existing work it was added to; it has one of each at most. */
const furtherWorkReads = (admin: AdminClient, organizationId: string, requestId: string) =>
  Promise.all([
    admin
      .from('service_cases')
      .select('id, case_number')
      .eq('organization_id', organizationId)
      .eq('source_request_id', requestId)
      .maybeSingle(),
    admin
      .from('work_request_entries')
      .select(
        'jobs(id, job_number, title), projects(id, project_number, name), service_cases(id, case_number)',
      )
      .eq('organization_id', organizationId)
      .eq('request_id', requestId)
      .maybeSingle(),
  ]);

export type FurtherWork = Awaited<ReturnType<typeof furtherWorkReads>>;

export async function readFurtherWork(
  admin: AdminClient,
  organizationId: string,
  requestId: string,
): Promise<FurtherWork> {
  return furtherWorkReads(admin, organizationId, requestId);
}

export type RequestWork = { label: string; href: string | null };

/** What the Anfrage became, linked under the name its own page gives it. */
export function requestWorkOf(
  [, , , , , convertedJob, convertedProject, convertedOffer]: LabelWave,
  [convertedServiceCase, attached]: FurtherWork,
): RequestWork | null {
  const link = (kind: WorkTargetKind, id: string, number: string | null, name: string) => ({
    label: `${WORK_TARGET_KIND_LABELS[kind]} ${number ?? name}`,
    // A conversion without a number has no detail route yet.
    href: number === null && !attached.data ? null : requestWorkHref({ kind, id, number }),
  });
  const offer = convertedOffer.data;
  if (offer) return { label: `Angebot ${offer.offer_number}`, href: offerDetailHref(offer.id) };
  const job = attached.data?.jobs ?? convertedJob.data;
  if (job) return link('job', job.id, job.job_number, job.title);
  const project = attached.data?.projects ?? convertedProject.data;
  if (project) return link('project', project.id, project.project_number, project.name);
  const serviceCase = attached.data?.service_cases ?? convertedServiceCase.data;
  return serviceCase ? link('service_case', serviceCase.id, serviceCase.case_number, '') : null;
}
