import 'server-only';

import { z } from '@/lib/zod';
import { uuidSchema } from '@/lib/validation/uuid';
import type { ActionResult } from '@/lib/action-result';
import { logReadErrors, logReadFailure } from '@/lib/data/read-request-cache';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';

import type { WorkEntityOption, WorkLifecycleSnapshot } from './types';

// The people a blocker names, read with the lifecycle snapshot, and the
// predecessors of the dependency dialog, read only while it is open. The
// actions in actions.ts authenticate the caller and pass the organization and user.

type OwnerOptions = Pick<WorkLifecycleSnapshot, 'ownOwnerId' | 'ownerOptions'>;
type EmployeeOwner = { id: string; user_id: string | null };
type ProfileName = { id: string; first_name: string | null; last_name: string | null };

/** A search from two typed characters on, or the first choices of the kind for an empty query. */
export const predecessorQuerySchema = z.object({
  type: z.enum(['job', 'project', 'instruction']),
  query: z
    .string()
    .trim()
    .max(100)
    .refine((query) => query === '' || query.length >= 2),
});
type PredecessorQuery = z.infer<typeof predecessorQuerySchema>;

const FIRST_PREDECESSORS = 25;
const FOUND_PREDECESSORS = 50;

const predecessorOptionsSchema = z
  .array(z.object({ id: uuidSchema, number: z.string().nullable(), title: z.string() }))
  .max(FOUND_PREDECESSORS);

type PredecessorOptionsResult = ActionResult<{ options: WorkEntityOption[] }>;

function predecessorReadFailed(error: { code: string }): PredecessorOptionsResult {
  logReadErrors('readPredecessorOptions: read failed', error);
  return { success: false, error: 'work_options_load_failed' };
}

export async function readPredecessorOptions(
  organizationId: string,
  { type, query }: PredecessorQuery,
): Promise<PredecessorOptionsResult> {
  const admin = createSupabaseAdminClient();
  const limit = query === '' ? FIRST_PREDECESSORS : FOUND_PREDECESSORS;
  if (type !== 'instruction') {
    // The database selects the matches in natural number order; a window cut
    // in text order and sorted afterwards skipped lower numbers.
    const result = await admin.rpc('search_work_predecessor_options', {
      p_organization_id: organizationId,
      p_kind: type,
      p_search: query,
      p_limit: limit,
    });
    const options = predecessorOptionsSchema.safeParse(result.data);
    if (result.error || !options.success)
      return predecessorReadFailed(result.error ?? { code: 'malformed_options' });
    return {
      success: true,
      options: options.data.map(({ id, number, title }) => ({
        value: id,
        label: number ? `${number} · ${title}` : title,
      })),
    };
  }
  const items = admin
    .from('job_instruction_items')
    .select('id, content, job_id')
    .eq('organization_id', organizationId);
  const { data, error } = await (query === '' ? items : items.ilike('content', `%${query}%`))
    .order('created_at')
    .limit(limit);
  if (error) return predecessorReadFailed(error);
  return {
    success: true,
    options: data.map((instruction) => ({
      value: instruction.id,
      label: instruction.content,
      description: instruction.job_id ? 'Auftragseintrag' : 'Projekteintrag',
    })),
  };
}

async function readOwnerProfiles(admin: AdminClient, employees: EmployeeOwner[]): Promise<ProfileName[]> {
  const userIds = employees.flatMap((employee) => (employee.user_id ? [employee.user_id] : []));
  const profilesResult = await readInBatches(userIds, (batch) =>
    admin
      .from('profiles')
      .select('id, first_name, last_name')
      .in('id', [...batch]),
  );
  if (profilesResult.error) {
    logReadFailure('loadOwnerOptions: profile read failed', {
      code: profilesResult.error.code,
      message: profilesResult.error.message,
    });
    throw new Error('work_options_load_failed');
  }
  return profilesResult.data;
}

function toOwnerOptions(
  employees: EmployeeOwner[],
  profileRows: ProfileName[],
): OwnerOptions['ownerOptions'] {
  const profiles = new Map(profileRows.map((profile) => [profile.id, profile]));
  return employees.map((employee) => {
    const profile = employee.user_id ? profiles.get(employee.user_id) : undefined;
    const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ');
    return {
      value: employee.id,
      label: name || 'Unbenannte Person',
    };
  });
}

export async function loadOwnerOptions(organizationId: string, userId: string): Promise<OwnerOptions> {
  const admin = createSupabaseAdminClient();
  // Every employee with an account is a possible owner; a cap here
  // dropped owners, and the actor's own record, above 200 employees.
  const employeesResult = await readCompleteRows(
    (from, to) =>
      admin
        .from('employee_records')
        .select('id, user_id')
        .eq('organization_id', organizationId)
        .not('user_id', 'is', null)
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
  if (employeesResult.error) {
    logReadFailure('loadOwnerOptions: employee read failed', {
      code: employeesResult.error.code,
      message: employeesResult.error.message,
    });
    throw new Error('work_options_load_failed');
  }
  const profiles = await readOwnerProfiles(admin, employeesResult.data);
  return {
    ownOwnerId: employeesResult.data.find((employee) => employee.user_id === userId)?.id ?? null,
    ownerOptions: toOwnerOptions(employeesResult.data, profiles),
  };
}

export async function loadOwnOwnerOption(organizationId: string, userId: string): Promise<OwnerOptions> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('employee_records')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new Error('work_options_load_failed');
  return {
    ownOwnerId: data?.id ?? null,
    ownerOptions: data ? [{ value: data.id, label: 'Ich' }] : [],
  };
}
