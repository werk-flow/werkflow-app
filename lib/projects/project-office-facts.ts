import 'server-only';

import { logReadFailure } from '@/lib/data/read-request-cache';
import { formatProfileName } from '@/lib/members/profile-name';
import type { OrgRole } from '@/lib/roles';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import type { ProjectDetailsResult } from './actions';
import type { ClientSite, ClientContact } from '@/lib/clients/types';

export type ProjectOfficeFacts = {
  location: {
    site: Pick<ClientSite, 'id' | 'name' | 'street' | 'postalCode' | 'city' | 'accessNotes'> | null;
    contact: Pick<ClientContact, 'id' | 'name' | 'role' | 'phone'> | null;
  } | null;
  names: Record<string, string[]> | null;
};

/** The page supplies its membership and the authorized project read. Only office jobs contribute names. */
export async function readProjectOfficeFacts(
  membership: { orgId: string; role: OrgRole },
  { project, jobs }: ProjectDetailsResult,
): Promise<ProjectOfficeFacts | null> {
  const { orgId, role } = membership;
  if (!canDoOfficeWork(role) || project.organizationId !== orgId) return null;
  const admin = createSupabaseAdminClient();
  const ids = jobs
    .filter((job) => job.organizationId === orgId && job.projectId === project.id)
    .map((job) => job.id);
  const [site, contact, team] = await Promise.all([
    project.siteId
      ? admin
          .from('client_sites')
          .select('id,name,street,postal_code,city,access_notes')
          .eq('organization_id', orgId)
          .eq('id', project.siteId)
          .single()
      : null,
    project.contactId
      ? admin
          .from('client_contacts')
          .select('id,name,role,phone')
          .eq('organization_id', orgId)
          .eq('id', project.contactId)
          .single()
      : null,
    readInBatches(ids, (batch) =>
      readCompleteRows(
        (from, to) =>
          admin
            .from('job_assignments')
            .select('job_id,person:profiles!job_assignments_user_id_fkey(first_name,last_name)')
            .eq('organization_id', orgId)
            .in('job_id', batch)
            .order('id')
            .range(from, to),
        LIST_ROW_CAP,
      ),
    ),
  ]);
  if (site?.error) logReadFailure('Project site', site.error);
  if (contact?.error) logReadFailure('Project contact', contact.error);
  if (team.error) logReadFailure('Project assignments', team.error);
  const names: Record<string, string[]> = {};
  for (const row of team.data ?? []) {
    (names[row.job_id] ??= []).push(
      row.person ? formatProfileName({ ...row.person, email: null }) : 'Unbekannt',
    );
  }
  return {
    location:
      site?.error || contact?.error
        ? null
        : {
            site: site?.data
              ? {
                  id: site.data.id,
                  name: site.data.name,
                  street: site.data.street,
                  postalCode: site.data.postal_code,
                  city: site.data.city,
                  accessNotes: site.data.access_notes,
                }
              : null,
            contact: contact?.data ?? null,
          },
    names: team.error ? null : names,
  };
}
