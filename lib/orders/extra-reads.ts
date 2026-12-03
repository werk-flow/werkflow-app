import 'server-only';

import { logReadFailure } from '@/lib/data/read-request-cache';
import { formatProfileName } from '@/lib/members/profile-name';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { WorkLeadTarget } from '@/lib/projects/work-lead-types';
import {
  fieldExtrasSchema,
  officeExtrasSchema,
  type FieldOrderExtra,
  type OfficeOrderExtra,
} from './extra-types';

// The reads of Nachträge (get_work_extras in
// supabase/migrations/20271001200000_record_an_extra_as_a_nachtrag.sql). Only
// the server reads them, with the service role, after its caller has
// established who may read what: readWorkOrders the office, which reads the
// price; the Nachweis's detail the assigned field worker and the lead, who
// read the field projection only.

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

async function readExtras(organizationId: string, target: WorkLeadTarget, withPrices: boolean) {
  return createSupabaseAdminClient().rpc('get_work_extras', {
    p_organization_id: organizationId,
    p_kind: target.targetType,
    p_work_id: target.targetId,
    p_with_prices: withPrices,
  });
}

/** The Nachträge of a job or project with their prices; null on a failed read. The caller checked the manager. */
export async function readOfficeWorkExtras(
  organizationId: string,
  target: WorkLeadTarget,
): Promise<OfficeOrderExtra[] | null> {
  const { data, error } = await readExtras(organizationId, target, true);
  const extras = officeExtrasSchema.safeParse(data);
  if (error || !extras.success) {
    logReadFailure('readOfficeWorkExtras: get_work_extras failed', error);
    return null;
  }
  return extras.data.map(({ events, ...extra }) => ({ ...extra, events: events.map(named) }));
}

/**
 * The Nachtrag of one Regie- oder Änderungsnachweis without its price: null
 * while it has none, `load_failed` on a failed read. The caller checked that
 * the viewer may read the Nachweis.
 */
export async function readFieldArtifactExtra(
  organizationId: string,
  target: WorkLeadTarget,
  artifactId: string,
): Promise<FieldOrderExtra | null | 'load_failed'> {
  const { data, error } = await readExtras(organizationId, target, false);
  const extras = fieldExtrasSchema.safeParse(data);
  if (error || !extras.success) {
    logReadFailure('readFieldArtifactExtra: get_work_extras failed', error);
    return 'load_failed';
  }
  const extra = extras.data.find((candidate) => candidate.artifactId === artifactId);
  return extra ? { ...extra, events: extra.events.map(named) } : null;
}
