import 'server-only';

import { logReadFailure } from '@/lib/data/read-request-cache';
import { formatProfileName } from '@/lib/members/profile-name';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import type { WorkLeadTarget } from '@/lib/projects/work-lead-types';
import {
  fieldExtraStateSchema,
  officeExtrasSchema,
  type FieldExtraState,
  type OfficeOrderExtra,
} from './extra-types';

// The reads of Nachträge (get_work_extras in
// supabase/migrations/20271003120000_record_an_extra_as_a_nachtrag.sql). Only
// the server reads them, with the service role, after its caller has
// established who may read what: readWorkOrders the office, which reads the
// price; the Nachweis's detail the assigned field worker and the lead, who
// read where the Nachtrag stands (get_artifact_extra_state) and nothing else.

type Person = { firstName: string | null; lastName: string | null; email: string | null } | null;

/** A step with the name of who took it instead of their profile fields. */
function named<Event extends { actor: Person }>({
  actor,
  ...event
}: Event): Omit<Event, 'actor'> & { actorName: string | null } {
  return {
    ...event,
    actorName: actor
      ? formatProfileName({ first_name: actor.firstName, last_name: actor.lastName, email: actor.email })
      : null,
  };
}

/** The Nachträge of a job or project with their prices; `load_failed` on a failed read or an overflow. The caller checked the manager. */
export async function readOfficeWorkExtras(
  organizationId: string,
  target: WorkLeadTarget,
): Promise<OfficeOrderExtra[] | 'load_failed'> {
  const { data, error } = await createSupabaseAdminClient().rpc('get_work_extras', {
    p_organization_id: organizationId,
    p_kind: target.targetType,
    p_work_id: target.targetId,
    p_limit: LIST_ROW_CAP,
  });
  // An overflow fails the parse: the section shows its failure, never a cut list.
  const extras = officeExtrasSchema.safeParse(data);
  if (error || !extras.success) {
    logReadFailure('readOfficeWorkExtras: get_work_extras failed', error);
    return 'load_failed';
  }
  return extras.data.map(({ events, ...extra }) => ({ ...extra, events: events.map(named) }));
}

/**
 * Where the Nachtrag of one Regie- oder Änderungsnachweis stands, without a
 * price: null while it has none, `load_failed` on a failed read. The caller
 * checked that the viewer may read the Nachweis.
 */
export async function readFieldArtifactExtra(
  organizationId: string,
  artifactId: string,
): Promise<FieldExtraState | null | 'load_failed'> {
  const { data, error } = await createSupabaseAdminClient().rpc('get_artifact_extra_state', {
    p_organization_id: organizationId,
    p_artifact_id: artifactId,
  });
  const state = fieldExtraStateSchema.safeParse(data);
  if (error || !state.success) {
    logReadFailure('readFieldArtifactExtra: get_artifact_extra_state failed', error);
    return 'load_failed';
  }
  return state.data;
}
